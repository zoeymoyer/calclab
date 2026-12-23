const APP_VERSION="0.18.1",UPDATE_DRAFT_KEY="calclab-update-draft";
/* V0.14.3: browser-owned top layer and focus. No shadow overlay stack. */
const motionAllowed=()=>!matchMedia("(prefers-reduced-motion: reduce)").matches;
const supportsPopover=typeof HTMLElement.prototype.showPopover==="function";
const popupIds=["functionMenu","calcContext"];
// The first focus target is neutral, not a destructive action or an editable field.
function focusPanel(panel){panel.querySelector(":scope > .panel-focus")?.focus({preventScroll:true});}
document.documentElement.dataset.inputMode="pointer";
document.addEventListener("pointerdown",()=>{document.documentElement.dataset.inputMode="pointer";},true);
document.addEventListener("keydown",e=>{if(e.key==="Tab"||e.key.startsWith("Arrow"))document.documentElement.dataset.inputMode="keyboard";},true);
function isNativeEditor(el){return !!el?.matches?.('#extraFields input:not([type=hidden]),#extraFields textarea,#extraFields select,.batch-controls input,.batch-controls select');}
function releaseNativeEditor(panel=document.getElementById("extraDialog")){
    const el=document.activeElement;
    if(!isNativeEditor(el)||!panel.contains(el))return false;
    el.blur();
    if(panel.open)focusPanel(panel);
    return true;
}
function closeToolSheet(){
    const panel=document.getElementById("extraDialog");
    if(!panel.open)return;
    releaseNativeEditor(panel);
    focusPanel(panel);
    panel.close();
    queueViewportSync();
}
function sheetScale(y){return 1-Math.min(.045,Math.abs(y)*.00024);}
function setSheetOffset(panel,y){panel.style.translate="0 "+y+"px";panel.style.scale=motionAllowed()?sheetScale(y)+" 1":"";}
function resetSheetOffset(panel){panel.style.translate="";panel.style.scale="";}

function isPopupOpen(panel){return supportsPopover?panel.matches(":popover-open"):panel.open;}
function openPopup(panel,trigger){
    if(isPopupOpen(panel))return;
    if(supportsPopover){try{panel.showPopover({source:trigger});}catch(e){if(e instanceof TypeError)panel.showPopover();else throw e;}}
    else panel.showModal();
}
function closePopup(panel){if(isPopupOpen(panel)){if(supportsPopover)panel.hidePopover();else panel.close();}}
function anyOverlayOpen(){return !!document.querySelector("dialog[open]")||popupIds.some(id=>isPopupOpen(document.getElementById(id)));}
for(const id of popupIds){
    const panel=document.getElementById(id);
    if(!supportsPopover)panel.removeAttribute("popover");
}
function bindPopup(panel,trigger,prepare){
    const sync=open=>trigger.setAttribute("aria-expanded",String(open));
    if(supportsPopover){
        panel.addEventListener("beforetoggle",e=>sync(e.newState==="open"));
        panel.addEventListener("toggle",()=>{if(isPopupOpen(panel)&&panel.contains(document.activeElement)&&document.activeElement.matches("button")&&document.documentElement.dataset.inputMode==="pointer")focusPanel(panel);});
        trigger.addEventListener("click",()=>{if(!isPopupOpen(panel))prepare();});
    }else{
        trigger.removeAttribute("popovertarget");
        trigger.addEventListener("click",()=>{if(isPopupOpen(panel)){closePopup(panel);sync(false);}else{prepare();openPopup(panel,trigger);sync(true);}});
        panel.addEventListener("close",()=>sync(isPopupOpen(panel)));
    }
}
/* A light-dismiss tap must not also enter a digit or focus a tool field.
   Native popover still owns the dismissal; the guard only consumes that same click. */
let dismissTap=null;
document.addEventListener("pointerdown",e=>{
    dismissTap=null;
    const id=[...popupIds].reverse().find(id=>isPopupOpen(document.getElementById(id)));
    if(!id)return;
    const panel=document.getElementById(id),trigger=id==="calcContext"?null:document.getElementById("openFunctionMenu");
    const path=e.composedPath();
    if(!path.includes(panel)&&!path.includes(trigger)){
        dismissTap={panel,trigger};e.preventDefault();
    }
},true);
document.addEventListener("pointercancel",()=>{dismissTap=null;},true);
document.addEventListener("click",e=>{
    if(!dismissTap)return;
    const {panel,trigger}=dismissTap;dismissTap=null;
    const path=e.composedPath();
    if(path.includes(panel)||path.includes(trigger))return;
    e.preventDefault();e.stopImmediatePropagation();closePopup(panel);
},true);
/* Modal backdrop click fallback: browsers own focus, modality and Escape.
   Use a paired outside down/click, so dragging a field outside does not dismiss. */
function outsidePanel(panel,e){const r=panel.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;}
for(const panel of document.querySelectorAll("dialog[data-overlay]")){
    let outsideDown=false;
    panel.addEventListener("pointerdown",e=>{outsideDown=e.target===panel&&outsidePanel(panel,e);});
    panel.addEventListener("click",e=>{
        if(outsideDown&&panel.open&&e.target===panel&&outsidePanel(panel,e)){e.preventDefault();if(panel.dataset.busy==="true"){outsideDown=false;return;}if(panel.id==="extraDialog")closeToolSheet();else panel.close();}
        outsideDown=false;
    });
}
/* Only direct-manipulation restore and the specialized keypad need explicit motion.
   A monotonic easing replaces sampled spring curves. */
function animateGesture(el,from,to,{duration=260}={}){
    if(!motionAllowed()||!el.animate)return null;
    const frame=m=>{
        const f={};
        if("y" in m)f.translate="0 "+m.y+"px";
        if("sx" in m)f.scale=m.sx+" 1";
        if("height" in m)f.height=Math.max(0,m.height)+"px";
        if("pad" in m)f.paddingTop=Math.max(0,m.pad)+"px";
        if("opacity" in m)f.opacity=m.opacity;
        return f;
    };
    return el.animate([frame(from),frame(to)],{duration,easing:"cubic-bezier(.22,.75,.25,1)"});
}

const DB_NAME = "calclab";
const DB_VERSION = 1;
const HISTORY_STORE = "history";
const MAX_HISTORY = 1000;

let dbPromise;
const settings = {getItem(k){try{return localStorage.getItem(k);}catch{return null;}},setItem(k,v){try{localStorage.setItem(k,v);}catch{}}};
const clampPref=(v,min,max,fallback)=>v===null||v===""||!Number.isFinite(Number(v))?fallback:Math.max(min,Math.min(max,Math.round(Number(v))));
let displayPrefs={decimals:clampPref(settings.getItem("calclab-decimals"),0,12,12),historySize:clampPref(settings.getItem("calclab-history-size"),75,150,100),grouping:settings.getItem("calclab-grouping")!=="false"};
function groupDisplay(s){return displayPrefs.grouping?s.replace(/^-?\d+/,m=>m.replace(/\B(?=(\d{3})+(?!\d))/g,",")):s.replaceAll(",","");}
function historyExpression(item){return item.type==="basic"?String(item.expression).replace(/\d[\d,]*(?:\.\d*)?(?:[eE][+-]?\d+)?/g,s=>groupDisplay(s.replaceAll(",",""))):item.expression;}
function historyResult(item){return item.type==="basic"&&Number.isFinite(item.rawResult)?formatNumber(item.rawResult):item.result;}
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
        req.onsuccess = () => {const db=req.result;db.onversionchange=()=>{db.close();dbPromise=null;};resolve(db);};
        req.onerror = () => reject(req.error||Error("历史存储不可用"));
    });
    const promise=dbPromise;promise.catch(()=>{if(dbPromise===promise)dbPromise=null;});return promise;
}

async function addHistory(entry) {
    await historyTransaction(store=>{store.add(entry);trimHistoryStore(store);});
    await refreshHistory().catch(()=>showTransient("历史已保存，显示待刷新"));
}
async function getHistory(limit=MAX_HISTORY) {
    if(limit<=0)return [];const db=await openDb();return new Promise((resolve,reject)=>{
        const tx=db.transaction(HISTORY_STORE,"readonly"),req=tx.objectStore(HISTORY_STORE).openCursor(null,"prev"),items=[];
        req.onsuccess=()=>{const cursor=req.result;if(!cursor)return resolve(items);items.push(cursor.value);if(items.length>=limit)return resolve(items);cursor.continue();};
        req.onerror=()=>reject(req.error||Error("历史读取失败"));tx.onabort=()=>reject(tx.error||Error("历史读取中断"));
    });
}
async function deleteHistory(id) {await historyTransaction(store=>store.delete(id));await refreshHistory().catch(()=>showTransient("历史已删除，显示待刷新"));}
async function clearHistory() {await historyTransaction(store=>store.clear());await refreshHistory().catch(()=>showTransient("历史已清空，显示待刷新"));}
function trimHistoryStore(store){
    const count=store.count();count.onsuccess=()=>{let excess=count.result-MAX_HISTORY;if(excess<=0)return;
        const req=store.openCursor();req.onsuccess=()=>{const cur=req.result;if(cur&&excess>0){if(!cur.value.favorite){cur.delete();excess--;}if(excess>0)cur.continue();}
            else if(excess>0){const fallback=store.openCursor();fallback.onsuccess=()=>{const c=fallback.result;if(c&&excess>0){c.delete();excess--;if(excess>0)c.continue();}};}};};
}
async function trimHistory(){await historyTransaction(trimHistoryStore);}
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

/* Exact rational intermediate values for ordinary decimal arithmetic.
   Bounded numerators/denominators keep adversarial input from freezing the UI.
   Transcendental functions, irrational roots and out-of-bound values use Number. */
function rational(n,d=1n){
    if(d===0n)return null;if(d<0n){n=-n;d=-d;}
    let a=n<0n?-n:n,b=d;while(b){const r=a%b;a=b;b=r;}
    if(a){n/=a;d/=a;}
    return n.toString().length<=240&&d.toString().length<=240?{n,d}:null;
}
function decimalRational(text){
    const m=String(text).match(/^(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
    if(!m||!(m[1]||m[2]))return null;
    const frac=m[2]||"",digits=(m[1]+frac).replace(/^0+/,"")||"0",exp=Number(m[3]||0)-frac.length;
    if(digits.length>120||!Number.isInteger(exp)||Math.abs(exp)>120)return null;
    const n=BigInt(digits);return exp>=0?rational(n*10n**BigInt(exp)):rational(n,10n**BigInt(-exp));
}
function exactBinary(a,b,op){
    if(!a||!b)return null;
    if(op==="+")return rational(a.n*b.d+b.n*a.d,a.d*b.d);
    if(op==="-")return rational(a.n*b.d-b.n*a.d,a.d*b.d);
    if(op==="*")return rational(a.n*b.n,a.d*b.d);
    if(op==="/")return rational(a.n*b.d,a.d*b.n);
    if(op==="^"&&b.d===1n&&b.n>=-30n&&b.n<=30n){
        const p=b.n<0n?-b.n:b.n;if(a.n===0n&&b.n<0n)return null;
        // Avoid growing extremely large exact integers.
        if(p>0n&&Math.max(a.n.toString().length,a.d.toString().length)*Number(p)>480)return null;
        return b.n<0n?rational(a.d**p,a.n**p):rational(a.n**p,a.d**p);
    }
    return null;
}
function evaluateExpression(text) {
    const src=normalizeInput(text).replace(/\s+/g,"");if(!src)return null;
    if(src.length>4096)throw Error("表达式过长");
    let i=0,depth=0;
    const node=(value,isPercent=false,exact=null)=>({value:exact?Number(exact.n)/Number(exact.d):value,isPercent,exact});
    const bin=(a,b,op)=>node(op==="+"?a.value+b.value:op==="-"?a.value-b.value:op==="*"?a.value*b.value:op==="/"?a.value/b.value:a.value**b.value,false,exactBinary(a.exact,b.exact,op));
    const peek=()=>src[i],eat=c=>peek()===c?(i++,true):false;
    function primary(){
        let v;
        if(eat("(")){if(++depth>128)throw Error("括号层级过深");v=add();depth--;if(!eat(")"))throw Error("括号不匹配");}
        else if(eat("π"))v=node(Math.PI);
        else if(eat("e"))v=node(Math.E);
        else{const m=src.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);if(!m)throw Error("表达式不完整");i+=m[0].length;v=node(Number(m[0]),false,decimalRational(m[0]));}
        while(eat("%"))v=node(v.value/100,true,v.exact?rational(v.exact.n,v.exact.d*100n):null);
        return v;
    }
    function power(){
        let a=primary();const op=peek();
        if(op&&"^#$".includes(op)){i++;let b=unary();if(op==="^")a=bin(a,b,"^");
        else if(op==="#"){if(a.value===0)throw Error("根指数不能为 0");a=node(b.value<0&&Number.isInteger(a.value)&&Math.abs(a.value%2)===1?-((-b.value)**(1/a.value)):b.value**(1/a.value));}
        else{if(a.value<=0||a.value===1||b.value<=0)throw Error("对数参数无效");a=node(Math.log(b.value)/Math.log(a.value));}}
        return a;
    }
    function unary(){if(eat("-")){const x=unary();return node(-x.value,x.isPercent,x.exact?rational(-x.exact.n,x.exact.d):null);}if(eat("+"))return unary();return power();}
    function mul(){let a=unary();while(peek()==="*"||peek()==="/"||peek()==="("||peek()==="π"||peek()==="e"){const op=peek();if(op==="*"||op==="/")i++;const b=unary();if(op==="/"&&(b.exact?b.exact.n===0n:b.value===0))throw Error("无法除以 0");a=bin(a,b,op==="/"?"/":"*");}return a;}
    function add(){let a=mul();while(peek()==="+"||peek()==="-"){const op=src[i++],b=mul(),d=b.isPercent?bin(a,b,"*"):b;a=bin(a,d,op);}return a;}
    const out=add();if(i!==src.length)throw Error("表达式不完整");if(!Number.isFinite(out.value))throw Error("结果超出范围");return out.value;
}
function roundSafe(value){return value===0?0:Number(value.toPrecision(15));}
let displayFormatter=null,displayFormatterKey="";
function formatNumber(value){const v=roundSafe(value),key=displayPrefs.decimals+":"+displayPrefs.grouping;if(Math.abs(v)>=1e15||(v!==0&&Math.abs(v)<1e-10))return v.toExponential(Math.min(10,displayPrefs.decimals)).replace(/\.?0+e/,"e");if(key!==displayFormatterKey){displayFormatter=new Intl.NumberFormat("zh-CN",{maximumFractionDigits:displayPrefs.decimals,useGrouping:displayPrefs.grouping});displayFormatterKey=key;}return displayFormatter.format(v);}
function makeToken(type, display, evalValue = display, extra = {}) { return {type, display, eval: evalValue, atomic: false, ...extra}; }
function cloneTokens(tokens) { return tokens.map(t => ({...t})); }

function parseDisplay(text) {
    const parts = String(text || "").match(/(?:\d[\d,]*(?:\.\d*)?|\.\d+)(?:[eE][+\-]?\d+)?|π|e|%|[+\-−×÷*/^()]/g) || [];
    return parts.map(part => {
        if (/^[\d.]/.test(part)) return makeToken("number", part, part.replaceAll(",", ""));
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
        span.textContent = token.type==="number" && !token.scientific && /^-?\d+(?:\.\d*)?$/.test(token.display.replaceAll(",","")) ? groupDisplay(token.display.replaceAll(",","")) : token.display;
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
    const t=makeToken("number",display,String(value),{atomic:true,scientific:true});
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
        saving=true;committed=true;lastAnswer=String(value);resultEl.textContent=formatNumber(value);fitResult();
        try{settings.setItem("calclab-last-answer",lastAnswer);}catch{}
        try{await addHistory({expression:shown,result:formatNumber(value),rawResult:value,createdAt:Date.now(),type:"basic",metadata:{tokens:snapshot}});}catch{showTransient("计算成功，历史未能保存");}
    }catch(e){errorEl.textContent=e.message;}finally{saving=false;}
}

function dateGroup(timestamp) {
    const d = new Date(timestamp), now = new Date();
    const day = x => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
    const diff = Math.round((day(now) - day(d)) / 86400000);
    if (diff === 0) return "今日";
    if (diff === 1) return "昨日";
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function timeText(ts) { const d = new Date(ts); return `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`; }

function groupHistory(items) {
    const groups=new Map();
    for(const item of items){const label=dateGroup(item.createdAt);if(!groups.has(label))groups.set(label,{label,items:[]});groups.get(label).items.push(item);}
    return [...groups.values()];
}

function restoreHistory(item) {
    if(item.type==="extra"&&item.metadata?.key==="formulaLibrary"&&item.metadata.template){if(historyDialog.open)historyDialog.close();openFormulaRun(item.metadata.template,item.metadata.values);return;}
    if(item.type==="metric"&&item.metadata?.mode){if(historyDialog.open)historyDialog.close();const m=item.metadata;openExtra("metric",[m.mode,m.a,m.b,m.type]);return;}
    if(item.type==="extra"&&item.metadata?.key){if(historyDialog.open)historyDialog.close();openExtra(item.metadata.key,item.metadata.values);return;}
    if(item.type!=="basic"){showTransient("该旧记录仅供查看");return;}
    editCalc(()=>{if(item.metadata?.tokens?.length)setTokens(item.metadata.tokens);else setExpression(item.expression);});
    if(historyDialog.open)historyDialog.close();
}

function historyRow(item, full = false) {
    const row = document.createElement("div"); row.className = "history-row";
    const main = document.createElement("div"); main.className = "history-main";
    const expr = document.createElement("div"); expr.className = "history-expression"; expr.textContent = historyExpression(item);
    const time = document.createElement("div"); time.className = "history-time"; time.textContent = timeText(item.createdAt);
    main.append(expr, time);
    const ans = document.createElement("div"); ans.className = "history-result"; ans.textContent = historyResult(item);
    row.append(main, ans);
    if (full) {
        const del = document.createElement("button"); del.className = "delete-history"; del.type = "button"; del.setAttribute("aria-label", "删除记录");
        del.innerHTML = `<svg viewBox="0 0 24 24"><path d="M9 3h6m-9 4h12m-1 0-.7 11.1a2 2 0 0 1-2 1.9H9.7a2 2 0 0 1-2-1.9L7 7m3 3v6m4-6v6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
        del.addEventListener("click", e => { e.stopPropagation(); deleteHistory(item.id); }); row.append(del);
    }
    row.addEventListener("click", () => restoreHistory(item));
    return row;
}

const RECENT_PAGE_SIZE=24;
let recentLimit=RECENT_PAGE_SIZE,recentHasMore=false,recentLoading=false,recentItems=[],recentLastScroll=0,recentRenderRevision=0;
function renderRecent(items,preserve=false,hasMore=false) {
    const revision=++recentRenderRevision,oldHeight=recentHistoryEl.scrollHeight,oldTop=recentHistoryEl.scrollTop;
    recentItems=items;recentHasMore=hasMore;
    if(!items.length){recentHistoryEl.innerHTML='<div class="empty-history">还没有计算历史</div>';recentLastScroll=0;return;}
    const stack=document.createElement("div");stack.className="recent-stack";
    if(hasMore){const more=document.createElement("button");more.className="recent-load-more";more.type="button";more.textContent="更早记录";more.onclick=()=>loadOlderRecent();stack.append(more);}
    let previousDay="",section;
    for(const item of items.slice().reverse()){
        const day=dateGroup(item.createdAt);
        if(day!==previousDay){section=document.createElement("section");section.className="recent-day";const title=document.createElement("div");title.className="recent-group-label";title.textContent=day;section.append(title);stack.append(section);previousDay=day;}
        const row=document.createElement("div");row.className="recent-row";row.innerHTML='<span class="expr"></span><span class="ans"></span>';
        const expression=historyExpression(item),answer=historyResult(item);
        row.querySelector(".expr").textContent=expression;row.querySelector(".ans").textContent=answer;
        row.title=expression+" = "+answer;row.addEventListener("click",()=>restoreHistory(item));section.append(row);
    }
    recentHistoryEl.replaceChildren(stack);
    requestAnimationFrame(()=>{if(revision!==recentRenderRevision)return;recentHistoryEl.scrollTop=preserve?Math.max(0,oldTop+recentHistoryEl.scrollHeight-oldHeight):recentHistoryEl.scrollHeight;recentLastScroll=recentHistoryEl.scrollTop;});
}
async function loadOlderRecent(){
    if(recentLoading||!recentHasMore)return;
    recentLoading=true;const revision=recentRenderRevision,next=Math.min(MAX_HISTORY,recentLimit+RECENT_PAGE_SIZE);
    try{const items=await getHistory(Math.min(MAX_HISTORY,next+1));if(revision!==recentRenderRevision)return;recentLimit=next;renderRecent(items.slice(0,next),true,items.length>next);}
    catch{showTransient("历史读取失败");}
    finally{recentLoading=false;}
}
recentHistoryEl.addEventListener("scroll",()=>{const top=recentHistoryEl.scrollTop;if(top<recentLastScroll&&top<=12&&recentHasMore)loadOlderRecent();recentLastScroll=top;},{passive:true});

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

const DESKTOP_HISTORY_PAGE=48;let desktopHistoryLimit=DESKTOP_HISTORY_PAGE;
function renderDesktopHistory(items){renderFull(items.slice(0,desktopHistoryLimit),desktopHistoryEl,false);if(items.length>desktopHistoryLimit){const b=uiButton("加载更早记录","desktop-history-more",async()=>{if(b.disabled)return;b.disabled=true;desktopHistoryLimit=Math.min(MAX_HISTORY,desktopHistoryLimit+DESKTOP_HISTORY_PAGE);const top=desktopHistoryEl.scrollTop;try{await refreshHistory();desktopHistoryEl.scrollTop=top;}catch{desktopHistoryLimit=Math.max(DESKTOP_HISTORY_PAGE,desktopHistoryLimit-DESKTOP_HISTORY_PAGE);b.disabled=false;showTransient("历史读取失败");}});desktopHistoryEl.append(b);}}
let historyRefreshId=0;
function desktopHistoryVisible(){return !!desktopHistoryEl.getClientRects().length;}
async function refreshHistory(){
    const id=++historyRefreshId,full=historyDialog.open,desktop=desktopHistoryVisible();
    const limit=full?MAX_HISTORY:Math.min(MAX_HISTORY,Math.max(recentLimit+1,desktop?desktopHistoryLimit+1:0)),items=await getHistory(limit);if(id!==historyRefreshId)return;
    renderRecent(items.slice(0,recentLimit),false,items.length>recentLimit);
    if(desktop)renderDesktopHistory(items);
    if(full){managedHistory=items;renderManagedHistory();}
    if(full&&navigator.storage?.estimate){try{const {usage=0}=await navigator.storage.estimate();document.getElementById("storageInfo").textContent="本地保存 · 当前站点约 "+(usage/1024/1024<.1?"<0.1":(usage/1024/1024).toFixed(1))+" MB · 自动保留最近 1000 条";}catch{}}
}
matchMedia("(min-width:768px)").addEventListener("change",()=>{if(!desktopHistoryVisible())desktopHistoryLimit=DESKTOP_HISTORY_PAGE;refreshHistory().catch(()=>{});});

function setScience(open) {
    document.querySelector('[data-action="science"]').setAttribute("aria-pressed",String(open));
    sciencePanel.classList.toggle("open", open);
    recentView.style.display = open ? "none" : "flex";
    sciencePanel.setAttribute("aria-hidden", String(!open));
    document.getElementById("scienceToggle").classList.toggle("science-active",open);
}


/* Undo stores expression edits, not committed history, with a bounded stack. */
const undoEdits=[],redoEdits=[],EDIT_LIMIT=100;
function captureEdit(){return {tokens:cloneTokens(expressionTokens),index:selectedTokenIndex,committed,closingEdit,replaceSelectedOnNumber,answer:lastAnswer};}
function applyEdit(s){expressionTokens=cloneTokens(s.tokens);selectedTokenIndex=s.index;committed=s.committed;closingEdit=s.closingEdit;replaceSelectedOnNumber=s.replaceSelectedOnNumber;lastAnswer=s.answer;renderExpression();updateLiveResult();}
function editCalc(fn){
    const before=captureEdit(),result=fn(),after=captureEdit();
    if(JSON.stringify(before.tokens)!==JSON.stringify(after.tokens)){undoEdits.push(before);if(undoEdits.length>EDIT_LIMIT)undoEdits.shift();redoEdits.length=0;}
    return result;
}
function undoCalc(){if(!undoEdits.length)return false;redoEdits.push(captureEdit());applyEdit(undoEdits.pop());return true;}
function redoCalc(){if(!redoEdits.length)return false;undoEdits.push(captureEdit());applyEdit(redoEdits.pop());return true;}
function clearCalc(){committed=false;expressionTokens=[];selectedTokenIndex=-1;closingEdit=false;replaceSelectedOnNumber=true;renderExpression();updateLiveResult();}

/* Strict paste: no dropping unknown characters, no evaluating arbitrary JS.
   Tab/newline separated numeric cells are added; percentages in a list are
   converted to explicit fractions to avoid contextual calculator percent semantics. */
function cleanPasteNumber(s){
    return s.replace(/[\d,.]+/g,v=>{
        if(v.includes(",")&&!/^\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(v))throw Error("千位分隔符格式不正确");
        return v.replaceAll(",","");
    });
}
function normalizePaste(raw){
    let s=String(raw??"").normalize("NFKC").trim().replace(/[−–]/g,"-").replace(/[×✕]/g,"*").replace(/÷/g,"/");
    if(!s||s.length>4096)throw Error("请粘贴 1–4096 个字符的数字或算式");
    const cells=s.split(/[\t\r\n]+/).map(x=>x.trim()).filter(Boolean);
    const num=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?%?$/;
    const cell=x=>cleanPasteNumber(x.replace(/^[¥￥$]\s*/,""));
    if(cells.length>1){
        const ns=cells.map(cell);if(!ns.every(x=>num.test(x)))throw Error("表格粘贴仅支持数字单元格，不能包含标题或文字");
        const percentages=ns.filter(x=>x.endsWith("%")).length;
        if(percentages&&percentages!==ns.length)throw Error("请勿混合粘贴百分比和普通数值");
        s=ns.map(x=>x.endsWith("%")?"("+x.slice(0,-1)+"/100)":"("+x+")").join("+");
    }else{
        s=cleanPasteNumber(s.replace(/^[¥￥$]\s*/,""));
        if(/\d\s+\d/.test(s))throw Error("多个数字请使用换行、制表符或运算符分隔");
        s=s.replace(/\s+/g,"");
    }
    if(!/^[\d.eEπ+\-*/^()%]+$/.test(s)||s.length>4096)throw Error("不支持的算式字符");
    const value=evaluateExpression(s),tokens=parseDisplay(s);
    if(value===null||!Number.isFinite(value)||tokens.map(t=>t.eval).join("")!==s)throw Error("无法识别完整算式");
    return {tokens,value};
}
function pasteCalculation(raw){const parsed=normalizePaste(raw);editCalc(()=>setTokens(parsed.tokens));return parsed.value;}

const calcContext=document.getElementById("calcContext"),pasteDialog=document.getElementById("pasteDialog"),pasteText=document.getElementById("pasteText"),pasteError=document.getElementById("pasteError");
let calcContextTarget=null;
function positionCalcContext(){
    if(!calcContextTarget||!isPopupOpen(calcContext))return;
    const r=calcContextTarget.getBoundingClientRect(),v=window.visualViewport;
    const left=(v?.offsetLeft||0)+8,right=Math.min(innerWidth,(v?.offsetLeft||0)+(v?.width||innerWidth))-8;
    const safeTop=matchMedia("(max-width:767px)").matches?(parseFloat(getComputedStyle(document.querySelector(".mobile-calculator")).paddingTop)||0):0;
    const top=Math.max(safeTop,v?.offsetTop||0)+8,bottom=Math.min(innerHeight,(v?.offsetTop||0)+(v?.height||innerHeight))-8;
    const maxWidth=Math.max(1,right-left);
    calcContext.style.setProperty("--context-max",maxWidth+"px");
    const w=calcContext.offsetWidth,h=calcContext.offsetHeight;
    const x=Math.max(left,Math.min(r.right-w,right-w));
    const below=r.bottom+7,above=r.top-h-7;
    const y=below+h<=bottom?below:above>=top?above:Math.max(top,Math.min(below,bottom-h));
    calcContext.style.setProperty("--context-x",x+"px");
    calcContext.style.setProperty("--context-y",y+"px");
}
function contextPage(page){
    for(const row of calcContext.querySelectorAll("[data-context-page]"))row.hidden=row.dataset.contextPage!==page;
    positionCalcContext();
}
function showCalcContext(target){
    if(anyOverlayOpen()&&!isPopupOpen(calcContext))return;
    calcContextTarget=target;
    const resultMode=target===resultEl,expr=displayExpression(),valid=!!expr&&resultEl.textContent!=="—";
    const b=k=>calcContext.querySelector('[data-calc-command="'+k+'"]');
    b("undo").disabled=!undoEdits.length;b("redo").disabled=!redoEdits.length;
    b("copy-primary").disabled=resultMode?resultEl.textContent==="—":!expr;
    b("copy-other").textContent=resultMode?"复制公式":"复制结果";
    b("copy-other").disabled=resultMode?!expr:resultEl.textContent==="—";
    b("copy-all").disabled=!valid;
    b("rmb").hidden=!resultMode;b("rmb").disabled=resultEl.textContent==="—";
    contextPage("primary");
    // Manual popover keeps the opening finger's pointerup from light-dismissing it.
    openPopup(calcContext,target);focusPanel(calcContext);positionCalcContext();
}
window.addEventListener("resize",positionCalcContext,{passive:true});
window.visualViewport?.addEventListener("resize",positionCalcContext,{passive:true});
window.visualViewport?.addEventListener("scroll",positionCalcContext,{passive:true});
function openPasteDialog(message=""){pasteText.value="";pasteError.textContent=message;pasteDialog.showModal();focusPanel(pasteDialog);}
document.getElementById("cancelPaste").onclick=()=>pasteDialog.close();
document.getElementById("applyPaste").onclick=()=>{try{pasteCalculation(pasteText.value);pasteText.blur();pasteDialog.close();showTransient("已粘贴");}catch(e){pasteError.textContent=e.message;}};
async function pasteFromClipboard(){
    try{if(!navigator.clipboard?.readText)throw Error();const s=await navigator.clipboard.readText();if(!s.trim())return openPasteDialog("剪贴板为空");try{pasteCalculation(s);showTransient("已粘贴");}catch(e){openPasteDialog(e.message);pasteText.value=s.slice(0,4096);}}
    catch{openPasteDialog();}
}
async function copyCalculation(text){try{await navigator.clipboard.writeText(text);showTransient("已复制");}catch{showTransient("当前环境无法复制");}}
calcContext.addEventListener("click",e=>{
    const b=e.target.closest("[data-calc-command]");if(!b||b.disabled)return;
    const k=b.dataset.calcCommand,resultMode=calcContextTarget===resultEl;
    if(k==="more"||k==="back"){contextPage(k==="more"?"more":"primary");focusPanel(calcContext);return;}
    closePopup(calcContext);
    if(k==="undo")undoCalc();else if(k==="redo")redoCalc();else if(k==="paste")pasteFromClipboard();
    else if(k==="reference")openReferencePicker(insertMainReference,"","variables");
    else if(k==="copy-primary")copyCalculation(resultMode?resultEl.textContent:displayExpression());
    else if(k==="copy-other")copyCalculation(resultMode?displayExpression():resultEl.textContent);
    else if(k==="copy-all")copyCalculation(displayExpression()+" = "+resultEl.textContent);
    else if(k==="rmb"){
        // Pass the displayed amount to the existing tool without silently rounding it.
        const value=resultEl.textContent.replaceAll(",","");
        openExtra("rmb",[value]);
    }
});
let calcHold=null,swallowOpeningClick=false;
function cancelCalcHold(){if(calcHold){clearTimeout(calcHold.timer);calcHold=null;}}
function fireCalcHold(hold){
    if(calcHold!==hold)return;
    cancelCalcHold();swallowOpeningClick=true;showCalcContext(hold.target);
}
// The guard lasts only until the next intentional pointerdown. The synthetic
// click from lifting the opening finger is ignored even if retargeted to the menu.
document.addEventListener("pointerdown",()=>{swallowOpeningClick=false;},true);
document.addEventListener("click",e=>{
    if(!swallowOpeningClick)return;
    swallowOpeningClick=false;e.preventDefault();e.stopImmediatePropagation();
},true);
for(const target of [expressionEl,resultEl]){
    target.addEventListener("pointerdown",e=>{
        if(e.button!==0||!e.isPrimary||anyOverlayOpen())return;
        cancelCalcHold();
        const hold={target,x:e.clientX,y:e.clientY,id:e.pointerId,timer:0};
        calcHold=hold;hold.timer=setTimeout(()=>fireCalcHold(hold),450);
    });
    target.addEventListener("contextmenu",e=>{
        e.preventDefault();
        if(calcHold){fireCalcHold(calcHold);return;}
        if(!isPopupOpen(calcContext)&&!swallowOpeningClick)showCalcContext(target);
    });
    target.addEventListener("keydown",e=>{if(e.key==="ContextMenu"||(e.shiftKey&&e.key==="F10")){e.preventDefault();e.stopPropagation();showCalcContext(target);}});
}
document.addEventListener("pointermove",e=>{if(calcHold&&e.pointerId===calcHold.id&&Math.hypot(e.clientX-calcHold.x,e.clientY-calcHold.y)>10)cancelCalcHold();},true);
for(const type of ["pointerup","pointercancel"])document.addEventListener(type,e=>{if(calcHold&&e.pointerId===calcHold.id)cancelCalcHold();},true);
document.addEventListener("keydown",e=>{
    swallowOpeningClick=false;
    if(e.key==="Escape"&&isPopupOpen(calcContext)){e.preventDefault();e.stopImmediatePropagation();closePopup(calcContext);}
},true);

expressionEl.addEventListener("click",e=>{const t=e.target.closest(".expr-token");if(t)selectToken(Number(t.dataset.index));else if(expressionTokens.length)selectToken(expressionTokens.length-1);});
document.querySelectorAll("[data-insert]").forEach(b=>b.addEventListener("click",()=>editCalc(()=>insertValue(b.dataset.insert))));
document.querySelectorAll("[data-sci]").forEach(b=>b.addEventListener("click",()=>editCalc(()=>applyScience(b.dataset.sci))));
document.querySelectorAll("[data-action]").forEach(b=>b.addEventListener("click",async()=>{
    const action=b.dataset.action;
    if(action==="clear")editCalc(clearCalc);
    else if(action==="negate")editCalc(toggleNegate);
    else if(action==="percent")editCalc(()=>insertValue("%"));
    else if(action==="backspace")editCalc(backspace);
    else if(action==="science")setScience(!sciencePanel.classList.contains("open"));
    else if(action==="equals")await commitCalculation();
}));
resultEl.addEventListener("click",e=>{if(e.detail===0&&document.documentElement.dataset.inputMode==="keyboard")showCalcContext(resultEl);});
document.getElementById("openHistoryBtn").addEventListener("click",()=>{resetHistoryManager();historyDialog.showModal();focusPanel(historyDialog);refreshHistory().catch(()=>showTransient("历史读取失败"));});

document.getElementById("closeHistoryBtn").addEventListener("click", () => historyDialog.close());
document.getElementById("clearHistoryBtn").addEventListener("click", e => {e.stopPropagation();pendingHistoryDelete=null;setHistoryConfirm(false);confirmDialog.showModal();focusPanel(confirmDialog);});
document.getElementById("cancelClearBtn").addEventListener("click", e => {e.stopPropagation();confirmDialog.close();});
confirmDialog.addEventListener("cancel",e=>{if(confirmDialog.dataset.busy==="true")e.preventDefault();});
document.getElementById("cancelClearBtn").addEventListener("click",e=>{if(confirmDialog.dataset.busy==="true")e.stopImmediatePropagation();},true);
document.getElementById("confirmClearBtn").addEventListener("click",async e=>{
    e.stopPropagation();if(!confirmDialog.open)return;const b=e.currentTarget;if(b.disabled)return;
    const ids=pendingHistoryDelete?.slice()||null;b.disabled=true;confirmDialog.dataset.busy="true";document.getElementById("cancelClearBtn").disabled=true;
    try{await protectedDataChange(ids?"删除历史":"清空历史",()=>ids?deleteHistoryBatch(ids):clearHistory());historySelected.clear();if(ids){historySelecting=false;renderManagedHistory();}historyManageStatus.textContent="删除完成 · 已保留本地恢复点";}
    catch(e){historyManageStatus.textContent="删除操作："+(e?.message||"失败，请重试");}
    finally{pendingHistoryDelete=null;b.disabled=false;confirmDialog.dataset.busy="false";document.getElementById("cancelClearBtn").disabled=false;confirmDialog.close();}
});

function calculatorKeyboardAvailable(){return !calculatorPage.hidden&&!anyOverlayOpen()&&!["INPUT","SELECT","TEXTAREA"].includes(document.activeElement?.tagName)&&!document.activeElement?.isContentEditable;}
document.addEventListener("paste",e=>{if(!calculatorKeyboardAvailable())return;const text=e.clipboardData?.getData("text/plain");if(!text)return;e.preventDefault();try{pasteCalculation(text);}catch(err){showTransient(err.message);}});
document.addEventListener("keydown",async e=>{
    if(!calculatorKeyboardAvailable()||e.altKey)return;
    if(e.metaKey||e.ctrlKey){const k=e.key.toLowerCase();if(k==="z"||k==="y"){e.preventDefault();if(k==="y"||e.shiftKey)redoCalc();else undoCalc();}return;}
    if(/^[0-9.]$/.test(e.key)||["+","-","*","/","^","%","(",")"].includes(e.key)){e.preventDefault();editCalc(()=>insertValue(e.key));}
    else if(e.key==="Backspace"||e.key==="Delete"){e.preventDefault();editCalc(backspace);}
    else if(e.key==="Enter"&&document.activeElement===resultEl){e.preventDefault();showCalcContext(resultEl);}
    else if(e.key==="Enter"||e.key==="="){e.preventDefault();await commitCalculation();}
});

angleBtn.textContent = angleMode === "deg" ? "Deg" : "Rad";
setExpression("");restoreUpdateDraft();
openDb().then(refreshHistory).catch(() => showTransient("历史存储初始化失败"));

if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) window.addEventListener("load", () => registerOfflineWorker().catch(()=>{}));


/* Independent tool sheets: one view per calculator, no old tool pages. */
const extraDialog=document.getElementById("extraDialog"),extraFields=document.getElementById("extraFields"),extraResult=document.getElementById("extraResult"),extraStatus=document.getElementById("extraStatus"),toolKeyboard=document.getElementById("toolKeyboard");
const todayISO=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
const days=d=>Date.parse(d+"T00:00:00Z")/86400000;
const iso=n=>new Date(n*86400000).toISOString().slice(0,10);
const pct=n=>n.toFixed(2)+"%";
const money=n=>new Intl.NumberFormat("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:displayPrefs.grouping}).format(n)+" 元";
const number=(label,unit="",value="")=>({label,type:"number",unit,value});
const choice=(label,options,value=options[0][0])=>({label,type:"select",options,value});
const date=(label,value=todayISO)=>({label,type:"date",value});
const signed=(v,suffix="",digits=2)=>(v>0?"+":"")+v.toFixed(digits)+suffix;
const modeNames={mom:"环比",yoy:"同比",normal:"普通对比"};
const unitNames={percent:"%",number:"",currency:"元"};
/* V0.15.2 — unrounded financial calculations; presentation rounds to cents. */
function validateLoan(p,n,annual,method){
    if(!Number.isFinite(p)||p<=0||p>1e12||!Number.isInteger(n)||n<1||n>1200||!Number.isFinite(annual)||annual<0||annual>1000||!["annuity","principal"].includes(method))throw Error("本金须大于0且不超过1万亿，期限1–1200月，年利率0–1000%");
}
function loanValues(p,n,annual,method){
    validateLoan(p,n,annual,method);
    const r=annual/1200,monthly=r===0?p/n:p*r/(-Math.expm1(-n*Math.log1p(r)));
    const total=method==="principal"?p+p*r*(n+1)/2:monthly*n;
    const first=method==="principal"?p/n+p*r:monthly,last=method==="principal"?p/n+p/n*r:monthly;
    return {total,interest:Math.max(0,total-p),first,last,ear:Math.expm1(12*Math.log1p(r))*100};
}
function loanSchedule(p,n,annual,method){
    const summary=loanValues(p,n,annual,method),r=annual/1200,log=Math.log1p(r),rows=[];
    for(let k=1;k<=n;k++){
        let principal,interest,balance,payment;
        if(method==="principal"||r===0){principal=p/n;balance=k===n?0:p*(n-k)/n;interest=p*(n-k+1)/n*r;payment=principal+interest;}
        else{const left=n-k;payment=summary.first;principal=payment*Math.exp(-(left+1)*log);interest=payment*(-Math.expm1(-(left+1)*log));balance=left===0?0:payment*(-Math.expm1(-left*log))/r;}
        rows.push({period:k,payment,principal,interest,balance});
    }
    return rows;
}
const totalInterest=rows=>rows.reduce((sum,x)=>sum+x.interest,0);
function shortenedLoanRows(balance,remaining,annual,method,originalPayment,originalPrincipal,prepaid){
    if(balance<=0)return [];
    const r=annual/1200,log=Math.log1p(r),rows=[];
    if(method==="principal"||r===0){
        const fixed=method==="principal"?originalPrincipal:originalPayment,n=Math.min(remaining,Math.max(1,Math.ceil(balance/fixed-1e-10)));
        for(let k=1;k<=n;k++){const before=Math.max(0,balance-(k-1)*fixed),after=k===n?0:Math.max(0,balance-k*fixed),principal=before-after,interest=before*r;rows.push({period:k,payment:principal+interest,principal,interest,balance:after});}
    }else{
        // Stable closed form: B(k)=M/r*(1-exp(k*log(1+r)+log(delta))).
        // delta includes the already-discounted remaining term and the extra principal.
        const q=balance*r/originalPayment,logDelta=q<0.5?Math.log1p(-q):Math.log(Math.exp(-remaining*log)+prepaid*r/originalPayment);
        const n=Math.min(remaining,Math.max(1,Math.ceil(-logDelta/log-1e-10)));let before=balance;
        for(let k=1;k<=n;k++){
            const after=k===n?0:Math.max(0,Math.min(before,originalPayment*(-Math.expm1(k*log+logDelta))/r)),principal=before-after,interest=before*r;
            rows.push({period:k,payment:principal+interest,principal,interest,balance:after});before=after;
        }
    }
    return rows;
}
function prepaymentData(p,n,annual,method,paid,amount,plan,fee=0){
    validateLoan(p,n,annual,method);validAmount(fee);if(plan!=="full")validAmount(amount);
    if(!Number.isInteger(paid)||paid<0||paid>=n)throw Error("已还期数须为0至贷款期限减1");
    if(!["reduce","shorten","full"].includes(plan))throw Error("请选择提前还款方案");
    const original=loanSchedule(p,n,annual,method),remaining=n-paid,balance=paid?original[paid-1].balance:p;
    if(!(balance>0))throw Error("贷款已结清");
    if(plan==="full")amount=balance;
    if(!(amount>0)||amount>balance+Math.max(1e-7,balance*1e-14))throw Error("提前还款本金须大于0且不超过剩余本金；可选择全部结清");
    amount=Math.min(amount,balance);const after=Math.max(0,balance-amount),baseline=original.slice(paid),oldInterest=totalInterest(baseline);
    let rows=after===0?[]:plan==="reduce"?loanSchedule(after,remaining,annual,method):shortenedLoanRows(after,remaining,annual,method,original[0].payment,p/n,amount);
    rows=rows.map(x=>({...x,period:x.period+paid}));
    const newInterest=totalInterest(rows),saved=oldInterest-newInterest;
    return {balance,amount,after,fee,remaining,months:rows.length,oldInterest,newInterest,saved,net:saved-fee,oldPayment:baseline[0].payment,newPayment:rows[0]?.payment||0,oldTotal:balance+oldInterest,newTotal:balance+newInterest+fee,rows};
}
function prepaymentRows(values){
    const r=prepaymentData(...values);
    return [["扣手续费净节省",money(r.net)],["节省利息",money(r.saved)],["提前还款前剩余本金",money(r.balance)],["本次提前偿还本金",money(r.amount)],["本次手续费",money(r.fee)],["提前还款后本金",money(r.after)],["原剩余期数",r.remaining+" 月"],["调整后剩余期数",r.months+" 月"],["缩短期数",r.remaining-r.months+" 月"],["原下期还款",money(r.oldPayment)],["新下期还款",money(r.newPayment)],["原剩余利息",money(r.oldInterest)],["调整后剩余利息",money(r.newInterest)],["原剩余总支出",money(r.oldTotal)],["新剩余总支出（含提前还款及费）",money(r.newTotal)]];
}
function parseCashFlows(raw){
    const text=String(raw).normalize("NFKC").replace(/−/g,"-").trim();
    if(!text||text.length>16000)throw Error("请输入现金流，最多16000字符");
    const parts=text.split(/[\s,，;；]+/).filter(Boolean);
    if(parts.length<2||parts.length>1201||parts.some(x=>!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(x)))throw Error("请输入2–1201个金额，用换行、空格或逗号分隔；空缺期请填0");
    const flows=parts.map(Number);if(flows.some(x=>!Number.isFinite(x)||Math.abs(x)>1e12))throw Error("单笔现金流绝对值须不超过1万亿");
    return flows;
}
function periodicIRR(flows){
    if(!Array.isArray(flows)||flows.length<2||flows.length>1201||flows.some(x=>!Number.isFinite(x)||Math.abs(x)>2e12))throw Error("现金流无效");
    const terms=flows.map((v,i)=>({v,i,log:Math.log(Math.abs(v))})).filter(t=>t.v!==0);
    let changes=0;for(let i=1;i<terms.length;i++)if(Math.sign(terms[i].v)!==Math.sign(terms[i-1].v))changes++;
    if(changes===0)throw Error("现金流必须同时有正数和负数");
    if(changes!==1)throw Error("现金流正负多次切换，IRR 可能多解或无解；本版仅计算一次符号变化的情况");
    // Solve in log(1+r). Scaling prevents overflow when discount rates are near -100%.
    const npvSign=x=>{let max=-Infinity;for(const t of terms)max=Math.max(max,t.log-t.i*x);let sum=0,c=0;for(const t of terms){const y=Math.sign(t.v)*Math.exp(t.log-t.i*x-max)-c,z=sum+y;c=(z-sum)-y;sum=z;}return sum;};
    const atZero=npvSign(0);if(Math.abs(atZero)<1e-13)return {rate:0,logRate:0};
    let lo=-64,hi=64,fl=npvSign(lo),fh=npvSign(hi);
    if(Math.sign(fl)===Math.sign(fh))throw Error("IRR 超出数值计算范围");
    for(let i=0;i<160;i++){const mid=(lo+hi)/2,f=npvSign(mid);if(f===0){lo=hi=mid;break;}if(Math.sign(f)===Math.sign(fl)){lo=mid;fl=f;}else hi=mid;if(hi-lo<1e-14)break;}
    const logRate=(lo+hi)/2,rate=Math.expm1(logRate);return {rate,logRate};
}
function rateText(r){const p=r*100;if(!Number.isFinite(p))return "超出数值范围";if(Math.abs(p)>=1e9)return p.toExponential(3)+"%";return pct(Math.abs(p)<5e-10?0:p);}
const irrPeriods={monthly:[12,"月"],quarterly:[4,"季度"],annual:[1,"年"],weekly:[52,"周"]};
function irrRows([cadence,raw]){
    const period=irrPeriods[cadence];if(!period)throw Error("请选择现金流周期");
    const flows=parseCashFlows(raw),r=periodicIRR(flows),inflow=flows.reduce((a,v)=>a+Math.max(0,v),0),outflow=flows.reduce((a,v)=>a+Math.max(0,-v),0);
    return [["有效年化 IRR",rateText(Math.expm1(r.logRate*period[0]))],[period[1]+"度 IRR",rateText(r.rate)],["名义年化（不复利）",rateText(r.rate*period[0])],["净现金流",money(inflow-outflow)],["流入合计",money(inflow)],["流出合计",money(outflow)],["现金流期数",String(flows.length-1)+" 期（另含期初）"]];
}
function reverseLoanRows([p,n,m,upfront=0,monthlyFee=0]){
    validAmount(p,m,upfront,monthlyFee);
    if(!(p>0&&m>0&&Number.isInteger(n)&&n>0&&n<=1200)||upfront>=p)throw Error("请检查到账本金、费用、月供与期限");
    const net=p-upfront,payment=m+monthlyFee,total=payment*n+upfront;
    if(payment*n<net-Math.max(1e-7,net*1e-14))throw Error("还款小于实际净到账，非负贷款利率无法成立；可使用 IRR 工具计算负收益率");
    const r=periodicIRR([net,...Array(n).fill(-payment)]);
    return [["月利率",rateText(r.rate)],["名义年利率",rateText(r.rate*12)],[upfront||monthlyFee?"有效年化 / 实际年化":"有效年化",rateText(Math.expm1(12*r.logRate))],[upfront||monthlyFee?"总融资成本（含费用）":"总利息",money(total-p)],[upfront||monthlyFee?"总计支付（含费用）":"总计还款",money(total)],...(upfront||monthlyFee?[["净到账本金",money(net)],["每月实付",money(payment)]]:[])];
}

function localDateTime(d,t="00:00"){const [y,m,day]=d.split("-").map(Number),[h,min]=t.split(":").map(Number);return new Date(y,m-1,day,h,min,0,0);}
function annualDate(d,year){const m=+d.slice(5,7),day=+d.slice(8,10);return year+"-"+String(m).padStart(2,"0")+"-"+String(Math.min(day,new Date(year,m,0).getDate())).padStart(2,"0");}
/* Official mainland China schedules, published by the State Council General Office.
   2026: https://www.beijing.gov.cn/zhengce/zhengcefagui/202511/t20251104_4258873.html
   2027: https://www.dxh.gov.cn/ZWGK/zc_zwgk/ZFWJ/TZGG/202611/t20261106_2875104.shtml */
const holidayRanges=[
 ["2026-01-01","2026-01-03","元旦"],["2026-02-15","2026-02-23","春节假期"],["2026-04-04","2026-04-06","清明节假期"],["2026-05-01","2026-05-05","劳动节假期"],["2026-06-19","2026-06-21","端午节"],["2026-09-25","2026-09-27","中秋节"],["2026-10-01","2026-10-07","国庆节假期"],
 ["2027-01-01","2027-01-03","元旦"],["2027-02-05","2027-02-13","春节假期"],["2027-04-03","2027-04-05","清明节假期"],["2027-05-01","2027-05-05","劳动节假期"],["2027-06-09","2027-06-09","端午节"],["2027-09-15","2027-09-15","中秋节"],["2027-10-01","2027-10-07","国庆节假期"]
];
const makeupDays=new Set(["2026-01-04","2026-02-14","2026-02-28","2026-05-09","2026-09-20","2026-10-10","2027-01-31","2027-02-14","2027-05-08","2027-09-26","2027-10-09"]);
const holidayStarts=holidayRanges.map(([start,,name])=>[start,name]);
const officialCalendarCovered=d=>d>="2026-01-01"&&d<="2027-12-31";
const officialHoliday=d=>holidayRanges.find(([a,b])=>d>=a&&d<=b);
function workingDay(d,official=true){
    const weekday=new Date(strictDay(d)*86400000).getUTCDay();
    if(official&&officialCalendarCovered(d)){if(makeupDays.has(d))return true;if(officialHoliday(d))return false;}
    return weekday!==0&&weekday!==6;
}
function officialWorkdayRange(start,end){
    const a=strictDay(start),b=strictDay(end);if(b<a)throw Error("结束日期不能早于开始日期");
    if(!officialCalendarCovered(start)||!officialCalendarCovered(end))throw Error("官方日历仅覆盖 2026–2027 年；其他年份请选择普通周一至周五");
    let work=0,holidays=0,weekends=0,makeup=0;
    for(let n=a;n<=b;n++){const d=iso(n);if(makeupDays.has(d)){work++;makeup++;}else if(officialHoliday(d))holidays++;else if(workingDay(d))work++;else weekends++;}
    return {total:b-a+1,work,holidays,weekends,makeup};
}
const repeatNames={once:"不重复",daily:"每天",weekly:"每周",monthly:"每月",yearly:"每年"};
function repeatTarget(date,clock,repeat,now){
    const anchor=localDateTime(date,clock);if(repeat==="once"||anchor>=now)return anchor;
    const today=todayFor(now),delta=strictDay(today)-strictDay(date);
    let offset=0,at;
    if(repeat==="daily"||repeat==="weekly"){
        const interval=repeat==="daily"?1:7;offset=Math.floor(delta/interval)*interval;
        at=localDateTime(iso(strictDay(date)+offset),clock);if(at<now)at=localDateTime(iso(strictDay(date)+offset+interval),clock);
    }else if(repeat==="monthly"||repeat==="yearly"){
        const interval=repeat==="monthly"?1:12,months=(+today.slice(0,4)-+date.slice(0,4))*12+ +today.slice(5,7)- +date.slice(5,7);
        offset=Math.floor(months/interval)*interval;at=localDateTime(clampedMonth(date,offset),clock);
        if(at<now)at=localDateTime(clampedMonth(date,offset+interval),clock);
    }else throw Error("无效的重复周期");
    return at;
}
function countdownTarget(values,now=new Date()){
    const [kind,name,date,time,holidayChoice="nearest",repeat="once",lunarMonth="1",lunarDay="1",lunarLeap="no"]=values,today=todayFor(now),clock=time||"18:00";
    let target,label=String(name||"").trim();
    if(kind==="weekend"){
        target=localDateTime(today);if([0,6].includes(target.getDay())&&!workingDay(today))label=label||"周末";
        else{while(![0,6].includes(target.getDay())||workingDay(todayFor(target)))target.setDate(target.getDate()+1);label=label||"周末";}
    }
    else if(kind==="offwork"){
        civilMinutes(today,clock);target=localDateTime(today,clock);while(target<=now||!workingDay(todayFor(target)))target.setDate(target.getDate()+1);label=label||"下班";
    }
    else if(kind==="holiday"){const next=holidayChoice==="nearest"?holidayRanges.find(x=>x[1]>=today):holidayRanges.find(x=>x[0]===holidayChoice);if(!next)throw Error("暂无下一次已公布的假期，请选择指定假期或自定义日期");target=localDateTime(next[0]);label=label||next[2];}
    else if(kind==="birthday"||kind==="anniversary"){strictDay(date);let d=annualDate(date,now.getFullYear());if(d<today)d=annualDate(date,now.getFullYear()+1);target=localDateTime(d);label=label||(kind==="birthday"?"生日":"纪念日");}
    else if(kind==="lunarBirthday"){
        const month=Number(lunarMonth),day=Number(lunarDay);if(!Number.isInteger(month)||month<1||month>12||!Number.isInteger(day)||day<1||day>30)throw Error("请选择有效农历月日");
        const year=solarToLunar(today).year,birthday=y=>{const months=lunarMonths(y),preferLeap=lunarLeap==="yes"&&months.some(m=>m.month===month&&m.leap),m=months.find(m=>m.month===month&&m.leap===preferLeap);return lunarToSolar(y,month,Math.min(day,m.length),preferLeap);};
        let d=birthday(year);if(d<today)d=birthday(year+1);target=localDateTime(d);label=label||"农历生日";
    }
    else if(kind==="custom"){civilMinutes(date,clock);if(!Object.hasOwn(repeatNames,repeat))throw Error("无效的重复周期");target=repeatTarget(date,clock,repeat,now);label=label||"自定义事件";}
    else throw Error("无效的事件类型");
    if(!Number.isFinite(+target))throw Error("请选择有效日期和时间");
    return {target,label};
}
function todayFor(d){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");}
function countdownRows(values,now=new Date()){
    const {target,label}=countdownTarget(values,now),diff=target-now,seconds=Math.floor(Math.abs(diff)/1000),day=Math.floor(seconds/86400),h=Math.floor(seconds%86400/3600),m=Math.floor(seconds%3600/60),s=seconds%60;
    return [["事件",label],["目标时间",todayFor(target)+" "+String(target.getHours()).padStart(2,"0")+":"+String(target.getMinutes()).padStart(2,"0")],["自然日差",String(days(todayFor(target))-days(todayFor(now)))+" 天"],[diff<0?"已过去":"剩余时间",day+" 天 "+h+" 小时 "+m+" 分 "+s+" 秒"]];
}
function lifeData(birth,expected,now=todayISO()){
    const elapsed=strictDay(now)-strictDay(birth);if(elapsed<0||!Number.isInteger(expected)||expected<1||expected>150||+birth.slice(0,4)+expected>9999)throw Error("出生日期不能晚于今天，参考年龄为 1–150 岁");
    const year=+now.slice(0,4),by=+birth.slice(0,4);let age=year-by-(now<annualDate(birth,year)?1:0);
    const target=annualDate(birth,by+expected),total=days(target)-days(birth),ratio=elapsed/total;
    const anniversary=annualDate(birth,year),nextBirthday=anniversary<now?annualDate(birth,year+1):anniversary;
    const prevBirthday=annualDate(birth,+nextBirthday.slice(0,4)-1);
    const birthdayDays=days(nextBirthday)-days(now),birthdayRatio=(days(now)-days(prevBirthday))/(days(nextBirthday)-days(prevBirthday));
    return {age,elapsed,target,ratio,remaining:Math.max(0,days(target)-days(now)),nextBirthday,birthdayDays,birthdayRatio};
}
function lifeGridData(birth,expected,mode="year",now=todayISO()){
    const r=lifeData(birth,expected,now),today=strictDay(now),year=+birth.slice(0,4),rows=[];let complete=0,current=0,future=0;
    if(!["year","month","week"].includes(mode))throw Error("方格粒度无效");
    for(let age=0;age<expected;age++){
        const start=strictDay(annualDate(birth,year+age)),end=strictDay(annualDate(birth,year+age+1)),cells=[];
        const add=(a,b)=>{const status=b<=today?"complete":a<=today?"current":"future";if(status==="complete")complete++;else if(status==="current")current++;else future++;cells.push(status);};
        if(mode==="year")add(start,end);
        else if(mode==="month")for(let m=0;m<12;m++)add(strictDay(clampedMonth(birth,age*12+m)),strictDay(clampedMonth(birth,age*12+m+1)));
        else for(let d=start;d<end;d+=7)add(d,Math.min(d+7,end));
        rows.push(cells);
    }
    return {rows,complete,current,future,total:complete+current+future,ratio:r.ratio};
}
function lifeMilestones(birth,now=todayISO()){
    const start=strictDay(birth),today=strictDay(now);if(today<start)throw Error("出生日期不能晚于今天");
    const items=[],add=(name,d)=>items.push({name,date:d,delta:strictDay(d)-today}),year=+birth.slice(0,4),byDay=(name,n)=>{const d=iso(start+n);if(d.length===10)add(name,d);};
    add("出生",birth);add("满月",clampedMonth(birth,1));byDay("出生满 42 天",42);byDay("出生满 100 天",100);
    if(year<9999){add("满 6 个月",clampedMonth(birth,6));}
    for(const n of [1000,5000,10000,20000,30000,40000,50000])byDay("出生满 "+n.toLocaleString("zh-CN")+" 天",n);
    for(const a of [1,2,3,5,10,12,16,18,20,25,30,35,40,50,60,70,80,90,100])if(year+a<=9999)add(a+" 周岁",annualDate(birth,year+a));
    return items.sort((a,b)=>a.date.localeCompare(b.date));
}
function rmbUpper(raw){
    const str=String(raw).trim();if(!/^\d{1,12}(?:\.\d{0,2})?$/.test(str))throw Error("请输入非负金额，整数最多12位，小数最多2位");
    const [whole,frac=""]=str.split("."),n=BigInt(whole),decimal=frac.padEnd(2,"0");
    const digits="零壹贰叁肆伍陆柒捌玖",places=["","拾","佰","仟"],groups=["","万","亿"];
    function four(v){let out="",zero=false;for(let i=3;i>=0;i--){const d=Math.floor(v/10**i)%10;if(d){if(zero&&out)out+="零";out+=digits[d]+places[i];zero=false;}else if(out)zero=true;}return out;}
    let v=n,parts=[];while(v>0n){parts.push(Number(v%10000n));v/=10000n;}
    let out="",pending=false;for(let i=parts.length-1;i>=0;i--){const p=parts[i];if(!p){if(out)pending=true;continue;}if(out&&(pending||p<1000))out+="零";out+=four(p)+groups[i];pending=false;}
    out=(out||"零")+"元";const j=+decimal[0],fen=+decimal[1];return out+(!j&&!fen?"整":(j?digits[j]+"角":fen?"零":"")+(fen?digits[fen]+"分":""));
}
const savedCountdowns=()=>{try{const a=JSON.parse(settings.getItem("calclab-countdowns")||"[]");return Array.isArray(a)?a:[];}catch{return [];}};
let countdownActiveId=null,countdownSortMode="soonest";
function saveCountdown(values,id=null){
    countdownTarget(values);const a=savedCountdowns(),existing=a.find(x=>x.id===id);
    if(existing){existing.values=values;}else{if(a.length>=100)throw Error("最多保存 100 个倒计时，请先删除不需要的事件");id=Date.now().toString(36)+Math.random().toString(36).slice(2,7);a.unshift({id,values});}
    settings.setItem("calclab-countdowns",JSON.stringify(a));if(!savedCountdowns().some(x=>x.id===id))throw Error("倒计时保存失败");return id;
}
function sortedCountdowns(now=new Date(),mode=countdownSortMode){
    const a=savedCountdowns(),pin=(a,b)=>Number(!!b.pinned)-Number(!!a.pinned);if(mode==="newest")return a.sort(pin);
    const decorated=a.map(item=>{try{const t=countdownTarget(item.values,now);return {item,label:t.label,time:+t.target};}catch{return {item,label:String(item.values[1]||""),time:Infinity};}});
    if(mode==="name")decorated.sort((a,b)=>pin(a.item,b.item)||a.label.localeCompare(b.label,"zh-CN"));
    else decorated.sort((a,b)=>{const rank=t=>!Number.isFinite(t)?2:t>=+now?0:1;return pin(a.item,b.item)||rank(a.time)-rank(b.time)||(rank(a.time)===1?b.time-a.time:a.time-b.time);});
    return decorated.map(x=>x.item);
}
function persistCountdown(result){
    try{countdownActiveId=saveCountdown(result.values,countdownActiveId);renderToolSupplement(result.values);extraStatus.textContent="倒计时已保存";}catch(e){extraStatus.textContent=e.message;}
}
const units={
 length:[["km","千米",1000],["m","米",1],["dm","分米",.1],["cm","厘米",.01],["mm","毫米",.001],["um","微米",1e-6],["nm","纳米",1e-9],["pm","皮米",1e-12],["mi","英里",1609.344],["yd","码",.9144],["ft","英尺",.3048],["in","英寸",.0254],["nmi","海里",1852],["chi","市尺",1/3],["cun","市寸",1/30],["zhang","市丈",10/3]],
 area:[["km2","平方千米",1e6],["m2","平方米",1],["dm2","平方分米",.01],["cm2","平方厘米",1e-4],["mm2","平方毫米",1e-6],["ha","公顷",1e4],["a","公亩",100],["mu","亩",2000/3],["acre","英亩",4046.8564224],["ft2","平方英尺",.09290304]],
 volume:[["m3","立方米",1000],["L","升",1],["dm3","立方分米",1],["mL","毫升",.001],["cm3","立方厘米",.001],["mm3","立方毫米",1e-6],["gal","美制加仑",3.785411784],["qt","美制夸脱",.946352946],["floz","美制液盎司",.0295735295625]],
 mass:[["kg","千克",1],["g","克",.001],["mg","毫克",1e-6],["ug","微克",1e-9],["t","吨",1000],["q","公担",100],["ct","克拉",.0002],["jin","市斤",.5],["liang","市两",.05],["qian","市钱",.005],["lb","磅",.45359237],["oz","盎司",.028349523125]],
 temperature:[["c","摄氏度"],["f","华氏度"],["k","开尔文"]],
 speed:[["m/s","米/秒",1],["km/s","千米/秒",1000],["km/h","千米/小时",1/3.6],["c","光速",299792458],["mach","马赫（标准海平面近似）",340.29],["mi/h","英里/时",.44704],["ft/s","英尺/秒",.3048],["kn","节",1852/3600]],
 time:[["yr","年（365天）",31536000],["wk","周",604800],["d","天",86400],["h","小时",3600],["min","分钟",60],["s","秒",1],["ms","毫秒",.001],["us","微秒",1e-6],["ns","纳秒",1e-9]],
 storage:[["B","字节",1],["bit","比特",1/8],["kB","千字节（十进制）",1e3],["MB","兆字节（十进制）",1e6],["GB","吉字节（十进制）",1e9],["TB","太字节（十进制）",1e12],["KiB","千字节（二进制）",1024],["MiB","兆字节（二进制）",1024**2],["GiB","吉字节（二进制）",1024**3],["TiB","太字节（二进制）",1024**4]]
};
const unitChoices=kind=>units[kind].map(([id,name])=>[id,name]);
const unitCategories=[["length","长度"],["area","面积"],["volume","体积"],["mass","重量"],["temperature","温度"],["speed","速度"],["time","时间"],["storage","存储"]];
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
/* V0.15.0 — local-only life calculators. No network or startup data requests. */
function strictDay(value){
    if(!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value))throw Error("请选择有效日期（1000–9999年）");
    const d=days(value);if(!Number.isFinite(d)||iso(d)!==value)throw Error("日期无效");return d;
}
function clampedMonth(value,offset){
    const [y,m,d]=value.split("-").map(Number),index=y*12+m-1+offset,year=Math.floor(index/12),month=index-year*12;
    if(year<1000||year>9999)throw Error("日期超出支持范围");
    return iso(Date.UTC(year,month,Math.min(d,new Date(Date.UTC(year,month+1,0)).getUTCDate()))/86400000);
}
function preciseAge(birth,end){
    const elapsed=strictDay(end)-strictDay(birth);if(elapsed<0)throw Error("出生日期不能晚于计算日期");
    let months=(+end.slice(0,4)-+birth.slice(0,4))*12+ +end.slice(5,7)- +birth.slice(5,7);
    if(clampedMonth(birth,months)>end)months--;
    return {years:Math.floor(months/12),months:months%12,days:strictDay(end)-strictDay(clampedMonth(birth,months)),elapsed};
}
function weekdayRange(start,end){
    const a=strictDay(start),b=strictDay(end);if(b<a)throw Error("结束日期不能早于开始日期");
    const total=b-a+1;let weekdays=Math.floor(total/7)*5;
    for(let i=0;i<total%7;i++){const w=new Date((a+i)*86400000).getUTCDay();if(w>=1&&w<=5)weekdays++;}
    return {total,weekdays,weekends:total-weekdays};
}
function civilMinutes(day,time){
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error("请输入有效时间");
    return strictDay(day)*1440+ +time.slice(0,2)*60+ +time.slice(3,5);
}
function validAmount(...values){if(values.some(v=>!Number.isFinite(v)||v<0||v>1e12))throw Error("数值须为 0–1 万亿之间");}
function cents(value){validAmount(value);const n=Math.round(value*100);if(Math.abs(value*100-n)>Math.max(1e-7,Math.abs(value*100)*Number.EPSILON))throw Error("金额最多保留两位小数");return n;}
function splitPayment(total,people){
    const amount=cents(total);if(!Number.isInteger(people)||people<1||people>100000)throw Error("人数须为 1–100000 的整数");
    const base=Math.floor(amount/people),remainder=amount-base*people;
    return {base,remainder,people};
}
/* Lunar month data: yize/solarlunar, const/lunarInfo.js (ISC), blob 5b355da73042d6883a1b9e8a502bfc9252e0cb96.
ISC License

Copyright (c) 2015, yize

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
*/
const lunarMonthData=[
    0x04bd8,0x04ae0,0x0a570,0x054d5,0x0d260,0x0d950,0x16554,0x056a0,0x09ad0,0x055d2,
    0x04ae0,0x0a5b6,0x0a4d0,0x0d250,0x1d255,0x0b540,0x0d6a0,0x0ada2,0x095b0,0x14977,
    0x04970,0x0a4b0,0x0b4b5,0x06a50,0x06d40,0x1ab54,0x02b60,0x09570,0x052f2,0x04970,
    0x06566,0x0d4a0,0x0ea50,0x06e95,0x05ad0,0x02b60,0x186e3,0x092e0,0x1c8d7,0x0c950,
    0x0d4a0,0x1d8a6,0x0b550,0x056a0,0x1a5b4,0x025d0,0x092d0,0x0d2b2,0x0a950,0x0b557,
    0x06ca0,0x0b550,0x15355,0x04da0,0x0a5b0,0x14573,0x052b0,0x0a9a8,0x0e950,0x06aa0,
    0x0aea6,0x0ab50,0x04b60,0x0aae4,0x0a570,0x05260,0x0f263,0x0d950,0x05b57,0x056a0,
    0x096d0,0x04dd5,0x04ad0,0x0a4d0,0x0d4d4,0x0d250,0x0d558,0x0b540,0x0b6a0,0x195a6,
    0x095b0,0x049b0,0x0a974,0x0a4b0,0x0b27a,0x06a50,0x06d40,0x0af46,0x0ab60,0x09570,
    0x04af5,0x04970,0x064b0,0x074a3,0x0ea50,0x06b58,0x05ac0,0x0ab60,0x096d5,0x092e0,
    0x0c960,0x0d954,0x0d4a0,0x0da50,0x07552,0x056a0,0x0abb7,0x025d0,0x092d0,0x0cab5,
    0x0a950,0x0b4a0,0x0baa4,0x0ad50,0x055d9,0x04ba0,0x0a5b0,0x15176,0x052b0,0x0a930,
    0x07954,0x06aa0,0x0ad50,0x05b52,0x04b60,0x0a6e6,0x0a4e0,0x0d260,0x0ea65,0x0d530,
    0x05aa0,0x076a3,0x096d0,0x04afb,0x04ad0,0x0a4d0,0x1d0b6,0x0d250,0x0d520,0x0dd45,
    0x0b5a0,0x056d0,0x055b2,0x049b0,0x0a577,0x0a4b0,0x0aa50,0x1b255,0x06d20,0x0ada0,
    0x14b63,0x09370,0x049f8,0x04970,0x064b0,0x168a6,0x0ea50,0x06b20,0x1a6c4,0x0aae0,
    0x092e0,0x0d2e3,0x0c960,0x0d557,0x0d4a0,0x0da50,0x05d55,0x056a0,0x0a6d0,0x055d4,
    0x052d0,0x0a9b8,0x0a950,0x0b4a0,0x0b6a6,0x0ad50,0x055a0,0x0aba4,0x0a5b0,0x052b0,
    0x0b273,0x06930,0x07337,0x06aa0,0x0ad50,0x14b55,0x04b60,0x0a570,0x054e4,0x0d160,
    0x0e968,0x0d520,0x0daa0,0x16aa6,0x056d0,0x04ae0,0x0a9d4,0x0a4d0,0x0d150,0x0f252,
    0x0d520
];
function lunarMonths(year){
    if(!Number.isInteger(year)||year<1900||year>2100)throw Error("支持农历 1900–2100 年");
    const info=lunarMonthData[year-1900],leap=info&15,months=[];
    for(let month=1;month<=12;month++){months.push({month,leap:false,length:info&(0x10000>>month)?30:29});if(month===leap)months.push({month,leap:true,length:info&0x10000?30:29});}
    return months;
}
const lunarYearStarts=[];
function lunarYearStart(year){
    if(!lunarYearStarts.length)lunarYearStarts.push(strictDay("1900-01-31"));
    for(let y=1900+lunarYearStarts.length-1;y<year;y++)lunarYearStarts.push(lunarYearStarts.at(-1)+lunarMonths(y).reduce((n,m)=>n+m.length,0));
    return lunarYearStarts[year-1900];
}
function solarToLunar(value){
    let x=strictDay(value),year=+value.slice(0,4);
    if(value<"1900-01-31"||value>"2100-12-31")throw Error("支持公历 1900-01-31 至 2100-12-31");
    let start=lunarYearStart(year);if(x<start){year--;start=lunarYearStart(year);}
    x-=start;for(const m of lunarMonths(year)){if(x<m.length)return {year,month:m.month,day:x+1,leap:m.leap};x-=m.length;}
    throw Error("日期超出支持范围");
}
function lunarToSolar(year,month,day,leap=false){
    const months=lunarMonths(year);let offset=lunarYearStart(year);
    for(const m of months){if(m.month===month&&m.leap===leap){
        if(!Number.isInteger(day)||day<1||day>m.length)throw Error("该农历月份只有 "+m.length+" 天");
        const result=iso(offset+day-1);if(result>"2100-12-31")throw Error("日期超出支持范围");return result;
    }offset+=m.length;}
    throw Error("该年份没有所选农历月份（或闰月）");
}
const lunarMonthNames=["正","二","三","四","五","六","七","八","九","十","冬","腊"];
function lunarDayName(day){const n="一二三四五六七八九十";return day===10?"初十":day===20?"二十":day===30?"三十":(day<10?"初":day<20?"十":"廿")+n[(day-1)%10];}
const cycleName=n=>{const i=((n%60)+60)%60;return "甲乙丙丁戊己庚辛壬癸"[i%10]+"子丑寅卯辰巳午未申酉戌亥"[i%12];};
function lunarCalendarRows([mode,solar,year,month,day,leap]){
    const date=mode==="lunar"?lunarToSolar(year,+month,+day,leap==="yes"):solar,r=solarToLunar(date),weekday=new Date(strictDay(date)*86400000).toLocaleDateString("zh-CN",{weekday:"long",timeZone:"UTC"}),yearIndex=r.year-1984;
    const lunar=r.year+" 年 "+(r.leap?"闰":"")+lunarMonthNames[r.month-1]+"月"+lunarDayName(r.day);
    return [[mode==="lunar"?"公历日期":"农历日期",mode==="lunar"?date:lunar],[mode==="lunar"?"农历日期":"公历日期",mode==="lunar"?lunar:date],["星期",weekday],["生肖（春节起）","鼠牛虎兔龙蛇马羊猴鸡狗猪"[((yearIndex%12)+12)%12]],["农历年干支",cycleName(yearIndex)+"年"],["日干支",cycleName(strictDay(date)-strictDay("2027-02-06")+52)+"日"]];
}

/* Investment calculations use user-entered assumptions, not live securities data. */
const fxCurrencies=[["CNY","人民币"],["USD","美元"],["EUR","欧元"],["HKD","港币"],["MOP","澳门元"],["JPY","日元"],["KRW","韩元"],["THB","泰铢"],["SGD","新加坡元"],["MYR","马来西亚林吉特"],["IDR","印尼盾"],["TWD","新台币"],["VND","越南盾"],["AUD","澳元"],["GBP","英镑"],["CAD","加元"],["NZD","新西兰元"],["CHF","瑞士法郎"],["PHP","菲律宾比索"],["RUB","卢布"],["AED","阿联酋迪拉姆"]].map(([k,n])=>[k,n+" "+k]);
function positionRows([mode,q,c,b,n,fee,target,lot]){
    validAmount(q,c,b,n,fee,target,lot);if(q<=0||b<=0||c<=0)throw Error("原持仓数量及价格须大于0");
    if(mode==="target"){if(target<=0||lot<=0)throw Error("目标成本及交易单位须大于0");if(c<=target)return [["所需补仓","0"],["当前成本",formatNumber(c)],["说明","当前成本已不高于目标"]];if(target<=b)throw Error("目标成本必须高于补仓价格");n=Math.ceil((q*(c-target)+fee)/(target-b)/lot)*lot;}
    if(n<=0)throw Error("补仓数量须大于0");const total=q*c+n*b+fee,avg=total/(q+n);if(!Number.isFinite(total)||total>1e18)throw Error("结果超出计算范围");
    return [[mode==="target"?"所需补仓数量":"补仓后平均成本",formatNumber(mode==="target"?n:avg)],...(mode==="target"?[["补仓后平均成本",formatNumber(avg)]]:[]),["补仓金额（含手续费）",money(n*b+fee)],["持仓总数量",formatNumber(q+n)],["持仓总成本",money(total)]];
}
function breakEvenRows([q,c,commission,min,other,fixed,price]){
    validAmount(q,c,commission,min,other,fixed,price);const a=commission/100,b=other/100;if(q<=0||c<=0||a+b>=1)throw Error("持仓数量与成本须大于0，费率合计小于100%");
    const gross=Math.max((q*c+fixed+min)/(1-b),(q*c+fixed)/(1-a-b)),sell=price*q,fee=Math.max(min,a*sell)+b*sell+fixed,profit=sell-fee-q*c;
    return [["盈亏平衡卖出价",formatNumber(gross/q)],["盈亏平衡成交额",money(gross)],...(price>0?[["预计卖出费用",money(fee)],["预计净盈亏",money(profit)],["预计收益率",pct(profit/(q*c)*100)]]:[])];
}
function investmentRows([initial,final,cash,fee,days]){
    validAmount(initial,final,cash,fee,days);if(initial<=0||days<=0)throw Error("投入本金及持有天数须大于0");const profit=final+cash-fee-initial,ratio=profit/initial,annual=ratio>=-1?Math.expm1(Math.log1p(ratio)*365/days):NaN;
    return [["净收益率",pct(ratio*100)],["净收益",money(profit)],["期末净价值",money(final+cash-fee)],["几何年化",Number.isFinite(annual)?pct(annual*100):"不适用（净价值为负或超出范围）"]];
}
function gridData([lo,hi,n,mode,q,tick,commission,min,other]){
    validAmount(lo,hi,n,q,tick,commission,min,other);if(lo<=0||hi<=lo||!Number.isInteger(n)||n<1||n>100||q<=0||tick<=0||commission+other>=100)throw Error("价格、交易单位或费率无效；网格数须为1–100");
    const aligned=x=>Math.abs(x/tick-Math.round(x/tick))<1e-7;if(!aligned(lo)||!aligned(hi)||hi/tick>1e12)throw Error("上下限须符合最小报价单位");
    const levels=Array.from({length:n+1},(_,i)=>Math.round((mode==="ratio"?lo*(hi/lo)**(i/n):lo+(hi-lo)*i/n)/tick)*tick),rows=[];
    for(let i=0;i<n;i++){const buy=levels[i],sell=levels[i+1];if(sell<=buy)throw Error("报价精度不足，存在重复网格价格");const cost=buy*q+Math.max(min,buy*q*commission/100),net=sell*q-Math.max(min,sell*q*commission/100)-sell*q*other/100-cost;rows.push({buy,sell,cost,net});}return rows;
}
function gridRows(v){const rows=gridData(v),sum=k=>rows.reduce((s,r)=>s+r[k],0),cost=sum("cost"),net=sum("net");return [["全部网格各成交一次净收益",money(net)],["全部买单所需资金",money(cost)],["相对资金收益率",pct(net/cost*100)],["单格净收益范围",money(Math.min(...rows.map(r=>r.net)))+" 至 "+money(Math.max(...rows.map(r=>r.net)))],["有效网格数",rows.length+" 格"]];}
function exchangeRows([from,to,a,r,date,source]){validAmount(a,r);if(r<=0)throw Error("汇率须大于 0");if(from===to&&r!==1)throw Error("同一币种汇率应为1");return [["换算金额",formatNumber(a*r)+" "+to],["反向汇率",formatNumber(1/r)],["使用汇率","1 "+from+" = "+formatNumber(r)+" "+to],["汇率来源",source&&date?source+" · "+date:"手动输入"]];}
let fxQuote=null,fxRequest=0,fxBusy=false,fxNotice="";
const FX_KEY="calclab-fx-cache";
function fxCache(){try{const a=JSON.parse(localStorage.getItem(FX_KEY)||"[]");return Array.isArray(a)?a.filter(r=>r&&typeof r.base==="string"&&typeof r.quote==="string"&&Number.isFinite(r.rate)&&r.rate>0&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)):[];}catch{return [];}}
function fxInputs(){return [...extraFields.querySelectorAll("[data-field]")];}
function resetFx(values){fxRequest++;fxBusy=false;fxNotice="";fxQuote=values?.[4]&&values?.[5]?{base:values[0],quote:values[1],rate:+values[3],date:values[4],source:values[5]}:null;}
function applyFx(quote,source){const [f,t,,r]=fxInputs();if(activeExtra!=="exchange"||f.value!==quote.base||t.value!==quote.quote)return;fxQuote={...quote,source};r.value=String(quote.rate);renderToolNumber(r);calcExtra();}
async function fetchFx(){
    const [f,t,,r]=fxInputs(),base=f.value,quote=t.value,oldRate=r.value,id=++fxRequest;fxBusy=true;fxNotice="";renderFxSupplement();const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);
    try{let data=base===quote?{base,quote,date:todayISO(),rate:1}:null;if(!data){const response=await fetch("https://api.frankfurter.dev/v2/rate/"+encodeURIComponent(base)+"/"+encodeURIComponent(quote),{signal:controller.signal,credentials:"omit",cache:"no-store"});if(!response.ok)throw Error("汇率服务暂不可用");data=await response.json();}
        if(data.base!==base||data.quote!==quote||!Number.isFinite(data.rate)||data.rate<=0||!/^\d{4}-\d{2}-\d{2}$/.test(data.date))throw Error("汇率响应无效");
        const record={base,quote,rate:data.rate,date:data.date,fetchedAt:Date.now()};try{localStorage.setItem(FX_KEY,JSON.stringify([record,...fxCache().filter(x=>x.base!==base||x.quote!==quote)].slice(0,80)));}catch{}
        if(id!==fxRequest||activeExtra!=="exchange"||!extraDialog.open)return;fxBusy=false;if(r.value===oldRate){fxNotice="已获取最新可用参考汇率";applyFx(record,base===quote?"同币种":"Frankfurter 参考价");}else{fxNotice="已缓存最新参考价；保留你手动编辑的汇率";renderFxSupplement();}
    }catch{if(id===fxRequest&&activeExtra==="exchange"){fxBusy=false;fxNotice="无法获取参考汇率，请使用缓存或手动输入";renderFxSupplement();}}finally{clearTimeout(timer);}
}
function renderFxSupplement(){
    toolSupplement.replaceChildren();const [f,t]=fxInputs();if(!f||!t)return;const cache=fxCache().find(x=>x.base===f.value&&x.quote===t.value),head=uiEl("div","detail-head"),section=uiEl("section","loan-detail"),latest=uiButton(fxBusy?"获取中…":"获取最新参考价","detail-action",fetchFx),cached=uiButton("使用缓存","detail-action",()=>{fxNotice="使用本地缓存";applyFx(cache,"Frankfurter 缓存");});latest.disabled=fxBusy;cached.disabled=!cache||fxBusy;head.append(latest,cached);section.append(head,uiEl("div","detail-note",fxNotice||"仅提交币种代码；参考价非实时成交价。"+(cache?" 本地缓存："+cache.date:"")));toolSupplement.append(section);
}
function safeAnalysisCell(v){const t=String(v);return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+|\d{1,3}(?:,\d{3})+(?:\.\d+)?)(?:%|[eE][+-]?\d+)?$/.test(t)?t:/^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(t.normalize("NFKC"))?"'"+t:t;}
function analysisTSV(headers,rows){return [headers,...rows].map(r=>r.map(v=>{const t=safeAnalysisCell(v);return /[\t\r\n"]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t;}).join("\t")).join("\n");}
function renderAnalysisTable(title,headers,rows,note="",options={}){
    toolSupplement.replaceChildren();const section=uiEl("section","loan-detail analysis-detail"),head=uiEl("div","detail-head analysis-head"),actions=uiEl("div","analysis-actions"),viewport=uiEl("div","schedule-viewport"),table=uiEl("table","schedule-table"),thead=uiEl("thead"),tr=uiEl("tr"),tbody=uiEl("tbody"),pager=uiEl("div","schedule-pager"),pos=uiEl("span","schedule-position"),status=uiEl("span","analysis-status");let page=0,ordered=rows;
    const csvCell=v=>'"'+safeAnalysisCell(v).replace(/"/g,'""')+'"';
    status.setAttribute("role","status");head.append(uiEl("strong","",title),actions);if(options.batch)section.classList.add("batch-detail");
    actions.append(uiButton("复制表格","detail-action",async()=>{try{await navigator.clipboard.writeText(analysisTSV(headers,ordered));status.textContent="已复制全部明细";}catch{status.textContent="无法访问剪贴板，可导出 CSV";}}),uiButton("导出 CSV","detail-action",()=>downloadLocalFile("CalcLab-"+title.replace(/[\/:*?"<>|]/g,"-").slice(0,100)+"-"+todayISO()+".csv","\uFEFF"+[headers,...ordered].map(r=>r.map(csvCell).join(",")).join("\r\n"),"text/csv;charset=utf-8")));section.append(head,status);
    if(note)section.append(uiEl("div","detail-note",note));
    if(options.effects){
        const tools=uiEl("div","analysis-sort"),sel=uiEl("select","analysis-sort-select");sel.setAttribute("aria-label","贡献明细排序");sel.addEventListener("focus",closeToolKeyboard);
        for(const [id,label] of [["original","原始顺序"],["abs","绝对贡献降序"],["desc","贡献值降序"],["asc","贡献值升序"]])sel.add(new Option(label,id));
        sel.onchange=()=>{const order=rows.map((r,i)=>({r,i,value:options.effects[i].value})),mode=sel.value;if(mode!=="original")order.sort((a,b)=>mode==="abs"?Math.abs(b.value)-Math.abs(a.value):mode==="desc"?b.value-a.value:a.value-b.value);ordered=order.map(x=>x.r);page=0;viewport.scrollLeft=0;draw();};
        tools.append(uiEl("span","","明细排序"),sel);section.append(tools,contributionChart(options.effects,options.rate));
    }
    const scrollNote=uiEl("div","analysis-scroll-note","左右滑动查看全部列 · 首列固定");section.append(scrollNote);
    viewport.tabIndex=0;viewport.setAttribute("role","region");viewport.setAttribute("aria-label",title+"，可横向滚动");headers.forEach(h=>{const th=uiEl("th","",h);th.scope="col";tr.append(th);});thead.append(tr);table.append(thead,tbody);viewport.append(table);section.append(viewport,pager);
    const prev=uiButton("‹ 上一页","detail-action",()=>{if(page>0){page--;draw();}}),next=uiButton("下一页 ›","detail-action",()=>{if((page+1)*12<ordered.length){page++;draw();}});pager.append(prev,pos,next);
    function draw(){tbody.replaceChildren();for(const r of ordered.slice(page*12,page*12+12)){const row=uiEl("tr");r.forEach((v,j)=>{const td=uiEl("td","",String(v));td.title=String(v);if(options.batch&&j===r.length-1)td.classList.add(v==="有效"?"batch-ok":/^(?:数值 )/.test(String(v))?"batch-neutral":"batch-warning");if(String(v).startsWith("+")&&options.effects)td.classList.add("analysis-pos");if(String(v).startsWith("-")&&options.effects)td.classList.add("analysis-neg");row.append(td);});tbody.append(row);}pos.textContent=(page+1)+" / "+Math.max(1,Math.ceil(ordered.length/12))+" · "+ordered.length+" 行";prev.disabled=page===0;next.disabled=(page+1)*12>=ordered.length;}draw();toolSupplement.append(section);
}
function updatePositionFields(){const x=fxInputs();if(x.length!==8)return;const target=x[0].value==="target";x[4].closest(".sheet-row").hidden=target;x[6].closest(".sheet-row").hidden=!target;x[7].closest(".sheet-row").hidden=!target;}

/* Professional analytics — all inputs are local, no telemetry. */
const paste=(label,placeholder)=>({label,type:"textarea",value:"",placeholder});
const proNum=x=>{if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(x))throw Error("请输入有效数值（不要带千分位或百分号）");const v=Number(x);if(!Number.isFinite(v)||Math.abs(v)>1e12)throw Error("数值绝对值不能超过1万亿");return v;};
function parseRows(raw,cols,label=false,max=500,parser=proNum){const lines=String(raw).trim().split(/\r?\n/).filter(x=>x.trim());if(!lines.length||lines.length>max)throw Error("请粘贴1–"+max+"行数据");const names=new Set();return lines.map((line,i)=>{const clean=line.trim(),p=clean.split(clean.includes("\t")?/\t/:/[,，]/.test(clean)?/[,，]/:/\s+/).map(x=>x.trim());if(p.length!==cols||p.some(x=>!x))throw Error("第"+(i+1)+"行应有"+cols+"列，使用制表符、逗号或空格分隔");if(label){if(names.has(p[0]))throw Error("名称不能重复："+p[0]);names.add(p[0]);return [p[0],...p.slice(1).map(parser)];}return p.map(parser);});}
const proFinite=(...x)=>{if(x.some(v=>!Number.isFinite(v)||Math.abs(v)>1e12))throw Error("数值超出范围");};
const valueText=(x,rate)=>rate?pct(x*100):formatNumber(x);
const deltaText=(x,rate)=>rate?signed(x*100,"pp"):(x>0?"+":"")+formatNumber(x);
const contributionShare=(x,d)=>Math.abs(d)<1e-14?"—":pct(x/d*100);
function cagrRows([a,b,y]){validAmount(a,b,y);if(a<=0||y<=0)throw Error("起始值和年数须大于0");const r=Math.expm1(Math.log(b/a)/y);if(!Number.isFinite(r))throw Error("结果超出范围");return [["复合年增长率",pct(r*100)],["累计增长率",pct((b/a-1)*100)],["增长量",formatNumber(b-a)]];}
function weightedRows([raw]){const data=parseRows(raw,2);if(data.some(x=>x[1]<0))throw Error("权重不可为负");const w=data.reduce((s,x)=>s+x[1],0);if(!w)throw Error("权重合计须大于0");return [["加权平均",formatNumber(data.reduce((s,[v,q])=>s+v*q/w,0))],["权重合计",formatNumber(w)],["数据行数",String(data.length)]];}
function goalRows([mode,n,d,p,round]){validAmount(n,d,p);if(d<=0||p<=0)throw Error("分母及目标比率须大于0");const x=p/100;let target=mode==="numerator"?d*x:n/x;if(round==="integer")target=mode==="numerator"?Math.ceil(target-1e-10):Math.floor(target+1e-10);if(mode==="denominator"&&target<=0)throw Error("目标分母必须大于0");const old=mode==="numerator"?n:d;return [[mode==="numerator"?"目标分子":"目标分母（上限）",formatNumber(target)],["与当前差值",formatNumber(target-old)],["当前比率",pct(n/d*100)],["反推后比率",pct((mode==="numerator"?target/d:n/target)*100)]];}
function roiRows([benefit,cost]){proFinite(benefit,cost);if(cost<=0)throw Error("投入须大于0");return [["ROI（收益 / 投入）",formatNumber(benefit/cost)+" 倍"],["净回报率",pct((benefit-cost)/cost*100)],["收益减投入",formatNumber(benefit-cost)]];}
function marginRows([rev,cost,other]){proFinite(rev,cost,other);if(rev<=0||cost<0||other<0)throw Error("收入须大于0，成本费用不可为负");return [["毛利率",pct((rev-cost)/rev*100)],["毛利",formatNumber(rev-cost)],["净利率（所填成本费用）",pct((rev-cost-other)/rev*100)],["净利",formatNumber(rev-cost-other)]];}
function tgiRows([n,d,b,t]){validAmount(n,d,b,t);if(d<=0||t<=0||b<=0||n>d||b>t)throw Error("分子不可超过分母，基准占比及分母必须大于0");return [["TGI",formatNumber(n/d/(b/t)*100)],["样本占比",pct(n/d*100)],["基准占比",pct(b/t*100)],["占比差",signed((n/d-b/t)*100,"pp")]];}
function funnelData(raw){const data=parseRows(raw,2,true,100);if(data.length<2||data[0][1]<=0||data.some((r,i)=>r[1]<0||(i&&r[1]>data[i-1][1])))throw Error("至少两步，首步大于0；同一漏斗计数须非负且逐步不增");return data;}
function funnelRows([raw]){const a=funnelData(raw),first=a[0][1],last=a.at(-1)[1];return [["整体转化率",pct(last/first*100)],["总流失量",formatNumber(first-last)],["总流失率",pct((1-last/first)*100)],["漏斗层级",String(a.length)]];}
function funnelTable(raw){const a=funnelData(raw);return a.map(([k,n],i)=>[k,formatNumber(n),i&&a[i-1][1]?pct(n/a[i-1][1]*100):i?"—":"100.00%",pct(n/a[0][1]*100),i?formatNumber(a[i-1][1]-n):"—"]);}
function chainData([mode,raw]){const data=parseRows(raw,3,true,8,x=>chainInput(x,mode));if(data.some(r=>r[1]<0||r[2]<0))throw Error("乘法因子须非负");const rate=mode==="percent",a=data.map(r=>r[1]/(rate?100:1)),b=data.map(r=>r[2]/(rate?100:1)),n=a.length,prod=x=>x.reduce((p,v)=>p*v,1),old=prod(a),cur=prod(b),delta=cur-old;
    const fact=[1];for(let i=1;i<=n;i++)fact[i]=fact[i-1]*i;
    const effects=a.map((x,i)=>{let sum=0;for(let mask=0;mask<2**n;mask++){if(mask&(1<<i))continue;let k=0,p=1;for(let j=0;j<n;j++){if(j===i)continue;if(mask&(1<<j)){k++;p*=b[j];}else p*=a[j];}sum+=(b[i]-x)*p*fact[k]*fact[n-k-1]/fact[n];}return sum;});return {rate,data,a,b,old,cur,delta,effects};}
function chainRows(v){const r=chainData(v);return [["整体波动",deltaText(r.delta,r.rate)],["当前值",valueText(r.cur,r.rate)],["对比值",valueText(r.old,r.rate)],["Shapley 贡献合计",deltaText(r.effects.reduce((a,b)=>a+b,0),r.rate)]];}
function chainTable(v){const r=chainData(v);return r.data.map(([name],i)=>[name,valueText(r.b[i],r.rate),valueText(r.a[i],r.rate),deltaText(r.b[i]-r.a[i],r.rate),deltaText(r.effects[i],r.rate),contributionShare(r.effects[i],r.delta)]);}
function structureData(raw){const a=parseRows(raw,5,true,200);if(a.some(([k,n0,d0,n1,d1])=>[n0,d0,n1,d1].some(x=>x<0)||!d0&&n0||!d1&&n1))throw Error("分子分母不可为负；分母为0时分子须为0");const sum=i=>a.reduce((s,r)=>s+r[i],0),d0=sum(2),d1=sum(4);if(!d0||!d1)throw Error("两期总分母均须大于0");const old=sum(1)/d0,cur=sum(3)/d1,delta=cur-old;
    const rows=a.map(([k,n,p,m,q])=>{const r0=p?n/p:q?m/q:0,r1=q?m/q:r0,w0=p/d0,w1=q/d1,value=(r1-r0)*(w0+w1)/2,structure=(w1-w0)*(r0+r1)/2;return {k,r0,r1,w0,w1,value,structure,total:value+structure,p,q};});return {old,cur,delta,rows,value:rows.reduce((s,r)=>s+r.value,0),structure:rows.reduce((s,r)=>s+r.structure,0)};}
function structureRows([raw]){const r=structureData(raw);return [["整体波动",signed(r.delta*100,"pp")],["当前值",pct(r.cur*100)],["对比值",pct(r.old*100)],["值影响",signed(r.value*100,"pp")],["结构影响",signed(r.structure*100,"pp")]];}
function structureTable(raw){const r=structureData(raw);return r.rows.map(x=>[x.k,x.q?pct(x.r1*100):"—",x.p?pct(x.r0*100):"—",x.p&&x.q?signed((x.r1-x.r0)*100,"pp"):"—",signed(x.value*100,"pp"),signed(x.structure*100,"pp"),signed(x.total*100,"pp"),contributionShare(x.total,r.delta),pct(x.w1*100),pct(x.w0*100)]);}
function ratioData([mode,a,b,c,d]){proFinite(a,b,c,d);if(b<=0||d<=0)throw Error("两期分母须大于0");const old=a/b,cur=c/d,delta=cur-old,num=(c-a)*(1/b+1/d)/2,den=(a+c)*(1/d-1/b)/2;return {old,cur,delta,num,den,rate:mode==="percent",a,b,c,d};}
function ratioRows(v){const r=ratioData(v);return [["整体波动",deltaText(r.delta,r.rate)],["当前值",valueText(r.cur,r.rate)],["对比值",valueText(r.old,r.rate)],["分子贡献",deltaText(r.num,r.rate)],["分母贡献",deltaText(r.den,r.rate)]];}
function ratioTable(v){const r=ratioData(v);return [["分子",r.c,r.a,r.c-r.a,deltaText(r.num,r.rate),contributionShare(r.num,r.delta)],["分母",r.d,r.b,r.d-r.b,deltaText(r.den,r.rate),contributionShare(r.den,r.delta)]];}
function normalTail(z){if(z===0)return .5;const x=Math.abs(z),t=1/(1+0.2316419*x),p=Math.exp(-x*x/2)/Math.sqrt(2*Math.PI)*t*(0.319381530+t*(-0.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));return z>=0?p:1-p;}
function normalQuantile(p){let lo=-12,hi=12;for(let i=0;i<64;i++){const m=(lo+hi)/2;if(1-normalTail(m)<p)lo=m;else hi=m;}return (lo+hi)/2;}
const pText=p=>p<0.0001?"<0.0001":p.toFixed(4);
const sigText=(p,a)=>pText(p)+" · "+(p<a?"显著":"不显著");
function wilson(x,n,z){const p=x/n,k=z*z/n,center=(p+k/2)/(1+k),half=z*Math.sqrt(p*(1-p)/n+k/(4*n))/(1+k);return [Math.max(0,center-half),Math.min(1,center+half)];}
function logGamma(x){const p=[676.5203681218851,-1259.1392167224028,771.3234287776531,-176.6150291621406,12.507343278686905,-0.13857109526572012,9.984369578019572e-6,1.5056327351493116e-7];if(x<.5)return Math.log(Math.PI)-Math.log(Math.sin(Math.PI*x))-logGamma(1-x);x--;let y=.99999999999980993;for(let i=0;i<p.length;i++)y+=p[i]/(x+i+1);const t=x+p.length-.5;return .5*Math.log(2*Math.PI)+(x+.5)*Math.log(t)-t+Math.log(y);}
function fisherExact(x,n,y,m){const k=x+y,N=n+m,lo=Math.max(0,k-m),hi=Math.min(k,n);if(hi-lo>10000)return null;const lc=(a,b)=>logGamma(a+1)-logGamma(b+1)-logGamma(a-b+1),l0=lc(n,x)+lc(m,y)-lc(N,k);let sum=0;for(let i=lo;i<=hi;i++){const l=lc(n,i)+lc(m,k-i)-lc(N,k);if(l<=l0+1e-7)sum+=Math.exp(l);}return Math.min(1,sum);}
function abConversion([x,n,y,m,alpha]){alpha=+alpha;validAmount(x,n,y,m);if(![x,n,y,m].every(Number.isSafeInteger)||!n||!m||x>n||y>m||n+m>1e9)throw Error("请输入整数且转化数不超过样本量；两组总样本不超过10亿");const p=x/n,q=y/m,d=p-q,pool=(x+y)/(n+m),se=Math.sqrt(pool*(1-pool)*(1/n+1/m)),z=normalQuantile(1-alpha/2),[pl,pu]=wilson(x,n,z),[ql,qu]=wilson(y,m,z),low=Math.max(-1,d-Math.hypot(p-pl,qu-q)),high=Math.min(1,d+Math.hypot(pu-p,q-ql)),small=Math.min(n*pool,n*(1-pool),m*pool,m*(1-pool))<5;
    const pv=small?fisherExact(x,n,y,m):Math.min(1,2*normalTail(Math.abs(d/se)));return {p,q,d,pv,low,high,small,alpha};}
function abRows(v){const r=abConversion(v);return [["绝对 Lift",signed(r.d*100,"pp")],["相对 Lift",r.q?signed(r.d/r.q*100,"%"):"—（对照为0）"],["实验组转化率",pct(r.p*100)],["对照组转化率",pct(r.q*100)],["双侧 p 值 / 显著性",r.pv===null?"期望频数不足，未检验":sigText(r.pv,r.alpha)],[Math.round((1-r.alpha)*100)+"% 差值置信区间",signed(r.low*100,"pp")+" 至 "+signed(r.high*100,"pp")],["检验方法",r.small?"Fisher 精确检验（小样本）":"双样本比例 Z 检验"]];}
function betaFraction(a,b,x){let c=1,d=1-(a+b)*x/(a+1);if(Math.abs(d)<1e-30)d=1e-30;d=1/d;let h=d;for(let m=1;m<=300;m++){let aa=m*(b-m)*x/((a+2*m-1)*(a+2*m));d=1+aa*d;c=1+aa/c;if(Math.abs(d)<1e-30)d=1e-30;if(Math.abs(c)<1e-30)c=1e-30;d=1/d;h*=d*c;aa=-(a+m)*(a+b+m)*x/((a+2*m)*(a+2*m+1));d=1+aa*d;c=1+aa/c;if(Math.abs(d)<1e-30)d=1e-30;if(Math.abs(c)<1e-30)c=1e-30;d=1/d;const step=d*c;h*=step;if(Math.abs(step-1)<3e-12)break;}return h;}
function regBeta(x,a,b){if(x<=0)return 0;if(x>=1)return 1;const f=Math.exp(logGamma(a+b)-logGamma(a)-logGamma(b)+a*Math.log(x)+b*Math.log1p(-x));return x<(a+1)/(a+b+2)?f*betaFraction(a,b,x)/a:1-f*betaFraction(b,a,1-x)/b;}
function tP(t,df){return df>1e6?Math.min(1,2*normalTail(Math.abs(t))):Math.max(0,Math.min(1,regBeta(df/(df+t*t),df/2,.5)));}
function tCritical(alpha,df){let lo=0,hi=100;for(let i=0;i<70;i++){const mid=(lo+hi)/2;if(tP(mid,df)>alpha)lo=mid;else hi=mid;}return (lo+hi)/2;}
function abMeanRows([n,a,s,m,b,t,alpha]){alpha=+alpha;proFinite(n,a,s,m,b,t);if(!Number.isInteger(n)||!Number.isInteger(m)||n<2||m<2||s<0||t<0)throw Error("两组样本量至少2，样本标准差非负");const d=a-b,v=s*s/n,w=t*t/m,se=Math.sqrt(v+w),df=(v+w)**2/(v*v/(n-1)+w*w/(m-1)),pv=se?tP(d/se,df):null,h=se?tCritical(alpha,df)*se:0;return [["绝对 Lift",formatNumber(d)],["相对 Lift",b?signed(d/b*100,"%"):"—（对照为0）"],["双侧 p 值 / 显著性",pv===null?"两组方差均为0，不执行检验":sigText(pv,alpha)],[Math.round((1-alpha)*100)+"% 差值置信区间",se?formatNumber(d-h)+" 至 "+formatNumber(d+h):"—"],["Welch 自由度",se?formatNumber(df):"—"]];}
function requiredN(p,q,alpha,power){const mid=(p+q)/2;return ((normalQuantile(1-alpha/2)*Math.sqrt(2*mid*(1-mid))+normalQuantile(power)*Math.sqrt(p*(1-p)+q*(1-q)))**2)/(q-p)**2;}
function sampleRows([mode,p,delta,n,alpha,power]){p/=100;delta/=100;alpha=+alpha;power=+power;if(!(p>0&&p<1))throw Error("基准转化率须在0–100%之间");if(mode==="sample"){if(!(delta>0&&p+delta<=1))throw Error("MDE须大于0且实验转化率不超过100%");const size=Math.ceil(requiredN(p,p+delta,alpha,power));if(!Number.isSafeInteger(size))throw Error("样本量超出计算范围");return [["每组所需样本量",formatNumber(size)],["两组合计",formatNumber(2*size)],["目标绝对 Lift",signed(delta*100,"pp")],["目标相对 Lift",signed(delta/p*100,"%")]];}
    if(!Number.isSafeInteger(n)||n<2||n>1e9)throw Error("每组样本量须为2–10亿整数");if(requiredN(p,1,alpha,power)>n)throw Error("样本量太少：即使提升至100%也达不到目标功效");let lo=0,hi=1-p;for(let i=0;i<70;i++){const mid=(lo+hi)/2;if(requiredN(p,p+mid,alpha,power)>n)lo=mid;else hi=mid;}return [["最小可检测绝对提升",signed(hi*100,"pp")],["相对 MDE",signed(hi/p*100,"%")],["目标实验转化率",pct((p+hi)*100)]];}
function updateSampleFields(){const x=fxInputs();if(x.length!==6)return;const sample=x[0].value==="sample";x[2].closest(".sheet-row").hidden=!sample;x[3].closest(".sheet-row").hidden=sample;}
function statsData([raw,method]){const a=String(raw).trim().split(/[\s,，;；]+/).map(proNum);if(!a.length||a.length>2000)throw Error("支持1–2000个数值");let mean=0,m2=0;a.forEach((x,i)=>{const d=x-mean;mean+=d/(i+1);m2+=d*(x-mean);});a.sort((x,y)=>x-y);const quantile=p=>{const h=(a.length-1)*p,i=Math.floor(h);return a[i]+(h-i)*((a[i+1]??a[i])-a[i]);},sd=Math.sqrt(Math.max(0,m2/a.length)),q1=quantile(.25),q3=quantile(.75),iqr=q3-q1,lo=method==="iqr"?q1-1.5*iqr:mean-3*sd,hi=method==="iqr"?q3+1.5*iqr:mean+3*sd;return {a,mean,sd,sample:a.length>1?Math.sqrt(Math.max(0,m2/(a.length-1))):null,quantile,lo,hi,outliers:a.filter(x=>x<lo||x>hi)};}
function statsRows(v){const r=statsData(v);return [["平均值",formatNumber(r.mean)],["样本量",String(r.a.length)],["中位数",formatNumber(r.quantile(.5))],["总体标准差",formatNumber(r.sd)],["样本标准差",r.sample===null?"—":formatNumber(r.sample)],...[[.25,"P25"],[.75,"P75"],[.9,"P90"],[.95,"P95"],[.99,"P99"]].map(([p,k])=>[k,formatNumber(r.quantile(p))]),["最大值 / 最小值",formatNumber(r.a.at(-1))+" / "+formatNumber(r.a[0])],["异常阈值",formatNumber(r.lo)+" 至 "+formatNumber(r.hi)],["异常值数量",String(r.outliers.length)]];}
function correlationRows([raw]){const a=parseRows(raw,2);if(a.length<2)throw Error("至少2对数据");let mx=0,my=0,xx=0,yy=0,xy=0;a.forEach(([x,y],i)=>{const dx=x-mx,dy=y-my;mx+=dx/(i+1);my+=dy/(i+1);xx+=dx*(x-mx);yy+=dy*(y-my);xy+=dx*(y-my);});if(xx<=0||yy<=0)throw Error("常量列的相关系数无定义");const r=Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy))),s=xy/xx;return [["Pearson 相关系数",formatNumber(r)],["R²",formatNumber(r*r)],["回归斜率",formatNumber(s)],["回归截距",formatNumber(my-s*mx)],["数据对数",String(a.length)]];}
const alphaChoice=()=>choice("显著性水平",[["0.05","5%（95% CI）"],["0.01","1%（99% CI）"],["0.1","10%（90% CI）"]]);
/* V0.16.4 — local-only discount, timezone and analysis additions. */
function multiDiscountData([price,qty,group,discountQty,rate,giftQty,coupon]){
    validAmount(price,qty,group,discountQty,rate,giftQty,coupon);
    if(price<=0||![qty,group,discountQty,giftQty].every(Number.isSafeInteger)||qty<1||qty>1e6||group<1||group>1e6||discountQty>group||rate>100||giftQty>1e6)throw Error("数量须为合理整数，优惠件数不超过活动组，折扣为0–100%");
    const unit=cents(price),groups=Math.floor(qty/group),discounted=groups*discountQty,gifts=groups*giftQty,totalQty=qty+gifts,origin=unit*qty,discount=Math.round(unit*discounted*(100-rate)/100);
    if(!Number.isSafeInteger(origin)||!Number.isSafeInteger(unit*totalQty)||!Number.isSafeInteger(discount))throw Error("金额超出计算范围");
    const couponUsed=Math.min(cents(coupon),origin-discount),paid=origin-discount-couponUsed;
    return {groups,discounted,gifts,totalQty,paid:paid/100,unit:paid/100/totalQty,saved:(origin-paid)/100,giftValue:gifts*unit/100,couponUsed:couponUsed/100};
}
function multiDiscountRows(v){const r=multiDiscountData(v);return [["最终实付",money(r.paid)],["实得件数",formatNumber(r.totalQty)+" 件"],["折算单价",money(r.unit)],["支付优惠金额",money(r.saved)],["赠品原价（同商品）",money(r.giftValue)],["参与活动组数",formatNumber(r.groups)],["优惠件数 / 赠品件数",formatNumber(r.discounted)+" / "+formatNumber(r.gifts)],["实际抵扣券金额",money(r.couponUsed)]];}
function shoppingComparison(raw){const data=parseRows(raw,3,true,100).map(([name,paid,qty])=>{validAmount(paid,qty);if(qty<=0)throw Error("实得数量须大于0");cents(paid);return {name,paid,qty,unit:paid/qty};}).sort((a,b)=>a.unit-b.unit);if(data.length<2)throw Error("至少输入两个方案");const best=data[0].unit;return {data,best,names:data.filter(r=>Math.abs(r.unit-best)<1e-10*Math.max(1,best)).map(r=>r.name)};}
function shoppingCompareRows([raw]){const r=shoppingComparison(raw);return [["最低单位价",money(r.best)],["最低价方案",r.names.join("、")],["方案数量",String(r.data.length)]];}
const zoneLabels=[["Asia/Shanghai","北京 / 上海"],["Asia/Hong_Kong","香港"],["Asia/Taipei","台北"],["Asia/Tokyo","东京"],["Asia/Seoul","首尔"],["Asia/Singapore","新加坡"],["Asia/Bangkok","曼谷"],["Asia/Kuala_Lumpur","吉隆坡"],["Asia/Jakarta","雅加达"],["Asia/Dubai","迪拜"],["Asia/Kolkata","印度"],["Europe/London","伦敦"],["Europe/Paris","巴黎"],["Europe/Berlin","柏林"],["Europe/Moscow","莫斯科"],["America/New_York","纽约"],["America/Chicago","芝加哥"],["America/Denver","丹佛"],["America/Los_Angeles","洛杉矶"],["America/Toronto","多伦多"],["America/Sao_Paulo","圣保罗"],["Australia/Sydney","悉尼"],["Australia/Perth","珀斯"],["Pacific/Auckland","奥克兰"],["Pacific/Honolulu","檀香山"],["Africa/Johannesburg","约翰内斯堡"],["Africa/Cairo","开罗"],["UTC","协调世界时 UTC"]];
let supportedZoneOptions=null;const zoneFormatCache=new Map();
function zoneOptions(){if(supportedZoneOptions)return supportedZoneOptions;let extra=[];try{extra=Intl.supportedValuesOf("timeZone");}catch{}const named=zoneLabels.filter(([z])=>{try{new Intl.DateTimeFormat("en",{timeZone:z});return true;}catch{return false;}}),keys=new Set(named.map(r=>r[0]));supportedZoneOptions=[...named,...extra.filter(z=>!keys.has(z)).map(z=>[z,z.replace(/_/g," ")])];return supportedZoneOptions;}
function zoneChoice(label,value){return {label,type:"select",options:zoneOptions,value};}
const clock=(label,value="12:00")=>({label,type:"time",value});
const overlapChoice=label=>choice(label,[["early","较早的一次"],["late","较晚的一次"]]);
function zoneFormatter(zone){if(!zoneFormatCache.has(zone)){try{if(zoneFormatCache.size>=24)zoneFormatCache.delete(zoneFormatCache.keys().next().value);zoneFormatCache.set(zone,new Intl.DateTimeFormat("en-GB",{timeZone:zone,calendar:"gregory",numberingSystem:"latn",hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}));}catch{throw Error("浏览器不支持该时区");}}return zoneFormatCache.get(zone);}
function wallParts(epoch,zone){const p=Object.fromEntries(zoneFormatter(zone).formatToParts(epoch).filter(x=>x.type!=="literal").map(x=>[x.type,x.value]));return {date:p.year.padStart(4,"0")+"-"+p.month+"-"+p.day,time:p.hour+":"+p.minute,second:p.second,ms:Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second)};}
function zoneOffset(epoch,zone){return (wallParts(epoch,zone).ms-epoch)/1000;}
function localToEpoch(day,time,zone,overlap="early"){
    const y=+day.slice(0,4);if(y<1900||y>2100)throw Error("时区工具支持1900–2100年");const wall=civilMinutes(day,time)*60000,offsets=new Set();
    for(let h=-48;h<=48;h+=6)offsets.add(zoneOffset(wall+h*3600000,zone));
    const matches=[...offsets].map(s=>wall-s*1000).filter(e=>wallParts(e,zone).ms===wall).sort((a,b)=>a-b);
    if(!matches.length)throw Error("该当地时间不存在（可能为夏令时跳转），请调整时间");
    return {epoch:overlap==="late"?matches.at(-1):matches[0],ambiguous:matches.length>1};
}
function offsetText(seconds){const s=Math.abs(seconds),h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=s%60,pad=n=>String(n).padStart(2,"0");return "UTC"+(seconds<0?"−":"+")+pad(h)+":"+pad(m)+(r?":"+pad(r):"");}
function zoneDateTime(epoch,zone){const p=wallParts(epoch,zone);return p.date+" "+p.time+(p.second!=="00"?":"+p.second:"");}
function zoneConvertRows([day,time,from,to,overlap]){
    const a=localToEpoch(day,time,from,overlap),p=wallParts(a.epoch,to),f=zoneOffset(a.epoch,from),t=zoneOffset(a.epoch,to),delta=strictDay(p.date)-strictDay(day);
    return [["目标时区时间",zoneDateTime(a.epoch,to)],["原时区时间",zoneDateTime(a.epoch,from)],["UTC 时间",zoneDateTime(a.epoch,"UTC")],["原 / 目标 UTC 偏移",offsetText(f)+" / "+offsetText(t)],["目标比原时区",signed((t-f)/3600," 小时")],["日期变化",delta===0?"同一天":delta>0?"次日（+"+delta+"天）":"前日（"+delta+"天）"],["重复时间处理",a.ambiguous?(overlap==="late"?"已选择较晚一次":"已选择较早一次"):"无需消歧"]];
}
function zonedDurationRows([start,startTime,from,startOverlap,end,endTime,to,endOverlap]){
    const a=localToEpoch(start,startTime,from,startOverlap),b=localToEpoch(end,endTime,to,endOverlap),sec=(b.epoch-a.epoch)/1000;if(sec<0)throw Error("结束瞬间不能早于开始瞬间");
    const h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;
    return [["实际经过时间",h+" 小时 "+m+" 分"+(s?" "+s+" 秒":"")],["总小时",formatNumber(sec/3600)+" 小时"],["总分钟",formatNumber(sec/60)+" 分钟"],["开始 UTC",zoneDateTime(a.epoch,"UTC")],["结束 UTC",zoneDateTime(b.epoch,"UTC")],["重复时间处理",a.ambiguous||b.ambiguous?"按所选较早/较晚时间计算":"无需消歧"]];
}
function inputUnit(x){let s=String(x).trim().replace(/％/g,"%").replace(/−/g,"-"),unit="";if(/pp$/i.test(s)){unit="pp";s=s.slice(0,-2).trim();}else if(s.endsWith("%")){unit="%";s=s.slice(0,-1).trim();}
    if(/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s))s=s.replace(/,/g,"");return {value:proNum(s),unit};}
function chainInput(x,mode){const r=inputUnit(x);if(r.unit==="pp")throw Error("pp 表示百分点变化，不能用作乘法因子");return mode==="percent"?r.value:r.value/(r.unit==="%"?100:1);}
function metricBatchData([mode,raw]){
    return parseRows(raw,3,true,500,x=>inputUnit(x)).map(([name,a,b])=>{const forced=mode==="auto"?"":mode,unit=forced||a.unit||b.unit||"number";if((a.unit&&a.unit!==unit)||(b.unit&&b.unit!==unit))throw Error(name+"：两期单位不一致，不能混用 %、pp 与普通量级");const d=b.value-a.value;return {name,unit,a:a.value,b:b.value,d,rel:a.value>0?d/a.value*100:null};});
}
function metricBatchRows(v){const rows=metricBatchData(v);return [["已计算指标",rows.length+" 项"],["上升 / 持平 / 下降",rows.filter(r=>r.d>0).length+" / "+rows.filter(r=>r.d===0).length+" / "+rows.filter(r=>r.d<0).length],["注意","不同单位不进行合计；非正基准不计算相对变化"]];}
function metricBatchTable(v){return metricBatchData(v).map(r=>{const u=r.unit==="number"?"":r.unit,level=x=>u==="%"?pct(x):u==="pp"?formatNumber(x)+"pp":formatNumber(x);return [r.name,level(r.b),level(r.a),u?signed(r.d,"pp"):deltaText(r.d,false),r.rel===null?"—":signed(r.rel,"%")];});}
function aaData([raw,alpha]){
    alpha=+alpha;const groups=parseRows(raw,3,true,12);if(groups.length<2)throw Error("至少两个对照桶");const pairs=[];
    if(groups.some(([k,x,n])=>!Number.isSafeInteger(x)||!Number.isSafeInteger(n)||n<1||x<0||x>n)||groups.reduce((s,r)=>s+r[2],0)>1e9)throw Error("各组样本量与转化数须为有效整数，合计不超过10亿");
    for(let i=0;i<groups.length;i++)for(let j=i+1;j<groups.length;j++){const [a,x,n]=groups[i],[b,y,m]=groups[j],r=abConversion([x,n,y,m,alpha]);pairs.push({a,b,...r});}
    let max=0;[...pairs].sort((a,b)=>(a.pv??1)-(b.pv??1)).forEach((r,i)=>{max=Math.max(max,Math.min(1,(r.pv??1)*(pairs.length-i)));r.adjusted=r.pv===null?null:max;});
    return {groups,pairs,alpha,flag:pairs.filter(r=>r.adjusted!==null&&r.adjusted<alpha).length,unavailable:pairs.filter(r=>r.pv===null).length};
}
function aaRows(v){const r=aaData(v);return [["校正后显著差异",r.flag+" / "+r.pairs.length+" 对"],["最大绝对差异",pct(Math.max(...r.pairs.map(x=>Math.abs(x.d)))*100).replace("%","pp")],["对照桶数",String(r.groups.length)],["无法检验的对数",String(r.unavailable)],["判断",r.flag?"存在统计差异，需排查分流":r.unavailable?"可检验对未发现显著差异，部分不可检验":"未发现显著差异（不代表等效）"]];}
function aaTable(v){const r=aaData(v);return r.pairs.map(x=>[x.a,x.b,pct(x.p*100),pct(x.q*100),signed(x.d*100,"pp"),x.q?signed(x.d/x.q*100,"%"):"—",x.pv===null?"—":pText(x.pv),x.adjusted===null?"—":pText(x.adjusted),x.adjusted===null?"未检验":x.adjusted<r.alpha?"✅ 显著":"❌ 不显著"]);}
function incrementRows([n,m,x,y,a,b,cost]){
    validAmount(n,m,x,y,cost);proFinite(a,b);if(!Number.isSafeInteger(n)||!Number.isSafeInteger(m)||n<1||m<1)throw Error("样本量须为正整数");const baseline=y/m*n,increment=x-baseline,refBenefit=b/m*n,benefit=a-refBenefit;
    return [["增量指标量",formatNumber(increment)],["实验组指标量",formatNumber(x)],["对照折算指标量",formatNumber(baseline)],["绝对 Lift（人均）",deltaText(x/n-y/m,false)],["相对 Lift",y?signed((x/n/(y/m)-1)*100,"%"):"—"],["增量收益",money(benefit)],["对照折算收益",money(refBenefit)],["实际补贴成本",money(cost)],["增量 ROI",cost?formatNumber(benefit/cost)+" 倍":"—（成本为0）"]];
}
const periodFields=()=>[{label:"当前周期（选填）",type:"text",value:"",optional:true,maxLength:60},{label:"对比周期（选填）",type:"text",value:"",optional:true,maxLength:60}];
function contributionDetail(key,v){
    let r,table,effects,periods,headers=["指标","当前值","对比值","波动","贡献(pp)","贡献占比"];
    if(key==="chain"){r=chainData(v);table=chainTable(v);effects=r.effects.map((x,i)=>({name:r.data[i][0],value:x}));periods=v.slice(2,4);}
    else if(key==="structure"){r=structureData(v[0]);r.rate=true;table=structureTable(v[0]);effects=r.rows.map(x=>({name:x.k,value:x.total}));periods=v.slice(1,3);headers=["指标","当前值","对比值","波动","贡献(pp)","贡献占比","值贡献(pp)","结构贡献(pp)","当前权重","对比权重"];table=table.map(x=>[...x.slice(0,4),x[6],x[7],x[4],x[5],x[8],x[9]]);}
    else{r=ratioData(v);table=ratioTable(v);effects=[{name:"分子",value:r.num},{name:"分母",value:r.den}];periods=v.slice(5,7);}
    if(!r.rate)headers[4]="贡献值";const title="核心贡献拆解 · "+(String(periods[0]||"当前周期").trim().slice(0,60)||"当前周期")+" "+valueText(r.cur,r.rate)+"（"+deltaText(r.delta,r.rate)+"） vs "+(String(periods[1]||"对比周期").trim().slice(0,60)||"对比周期")+" "+valueText(r.old,r.rate);
    return {title,headers,table,effects,rate:r.rate};
}
function contributionChart(effects,rate){
    const root=uiEl("div","contribution-chart"),data=[...effects].sort((a,b)=>Math.abs(b.value)-Math.abs(a.value)).slice(0,8),max=Math.max(0,...data.map(x=>Math.abs(x.value))),head=uiEl("div","contribution-chart-head");
    head.append(uiEl("span","","负贡献"),uiEl("span","",effects.length>8?"绝对贡献前8项":"正负贡献"),uiEl("span","","正贡献"));root.append(head);
    for(const x of data){const row=uiEl("div","contribution-chart-row"),name=uiEl("span","contribution-name",x.name),track=uiEl("div","contribution-track"),fill=uiEl("span","contribution-fill "+(x.value<0?"negative":"positive")),val=uiEl("span","contribution-val",deltaText(x.value,rate));fill.style.width=(max?Math.abs(x.value)/max*50:0)+"%";track.setAttribute("aria-hidden","true");track.append(fill);row.append(name,track,val);root.append(row);}return root;
}
function timezoneConfigs(){return {
 timezone:{title:"全球时区转换",hint:"使用设备浏览器 IANA 时区规则（1900–2100）。夏令时跳过的当地时间不可用；重复时间请选择较早或较晚一次。未来规则可能变更。",fields:[date("原时区日期"),clock("原时区时间"),zoneChoice("原时区","Asia/Shanghai"),zoneChoice("目标时区","America/New_York"),overlapChoice("重复时间选择")],calc:zoneConvertRows},
 zonedDuration:{title:"跨时区时间间隔",hint:"分别输入起终点当地日期、时间与时区，换成 UTC 后算实际经过时长，包含夏令时影响。",fields:[date("开始日期"),clock("开始时间"),zoneChoice("开始时区","Asia/Shanghai"),overlapChoice("开始重复时间"),date("结束日期"),clock("结束时间","18:00"),zoneChoice("结束时区","America/New_York"),overlapChoice("结束重复时间")],calc:zonedDurationRows}
};}

/* V0.17.0 — bounded, local table parsing and row calculations; no eval or network. */
const BATCH_MAX_TEXT=64000,BATCH_MAX_ROWS=500,BATCH_MAX_COLS=30;
const batchDelimiters=[["auto","自动识别"],["tab","制表符（Excel）"],["comma","逗号（CSV）"],["semicolon","分号"],["single","单列（每行一个值）"]];
const batchOperations=[["inspect","预览 / 检查"],["summary","单列汇总"],["add","A + B"],["subtract","A − B"],["multiply","A × B"],["divide","A ÷ B"],["ratio","A ÷ B（占比 / QC）"],["growth","A ÷ B − 1（同比 / 环比）"],["ppdiff","A − B（百分点差，裸数按百分数）"],["formula","自定义公式（公式库）"]];
const batchExample="目的地\t当前间夜\t对比间夜\t当前CR\t对比CR\n香港\t12,500\t11,000\t12.5%\t11.8%\n日本\t8,600\t7,800\t10.2%\t10.4%\n韩国\t5,200\t5,500\t8.1%\t";
const batchColumnName=i=>i<26?String.fromCharCode(65+i):"A"+String.fromCharCode(65+i-26);
const batchColumnOptions=[["","请选择列"],...Array.from({length:BATCH_MAX_COLS},(_,i)=>[String(i),batchColumnName(i)])];
let batchParseCache=null,batchModelCache=null,batchColumnSignature=null,batchPendingTemplate=null,batchTemplateNotice="";
function readDelimited(raw,delimiter,bounded=true){
    const rows=[];let row=[],field="",quoted=false,afterQuote=false,started=false;
    const pushField=()=>{row.push(field);if(bounded&&row.length>BATCH_MAX_COLS)throw Error("最多支持"+BATCH_MAX_COLS+"列");field="";afterQuote=false;started=false;};
    const pushRow=()=>{pushField();rows.push(row);if(bounded&&rows.length>BATCH_MAX_ROWS+1)throw Error("最多支持"+BATCH_MAX_ROWS+"行数据（另加表头）");row=[];};
    for(let i=0;i<raw.length;i++){const ch=raw[i];
        if(quoted){if(ch==='"'){if(raw[i+1]==='"'){field+='"';i++;}else{quoted=false;afterQuote=true;}}else field+=ch;continue;}
        if(afterQuote&&ch!=="\r"&&ch!=="\n"&&ch!==delimiter){if(ch===" "||ch==="\t"&&delimiter!=="\t")continue;throw Error("第"+(rows.length+1)+"行引号后应为分隔符或换行");}
        if(ch===delimiter){pushField();continue;}
        if(ch==="\r"||ch==="\n"){if(ch==="\r"&&raw[i+1]==="\n")i++;pushRow();continue;}
        if(ch==='"'&&!started&&field===""){quoted=true;started=true;continue;}
        field+=ch;started=true;
    }
    if(quoted)throw Error("第"+(rows.length+1)+"行引号未闭合");
    if(started||afterQuote||field!==""||row.length)pushRow();
    return rows;
}
function detectBatchDelimiter(raw){
    // Evaluate complete logical rows for each separator. A stray tab in CSV text
    // must not outrank a consistent, correctly quoted comma/semicolon table.
    const candidates=[];
    for(const [id,sep,priority] of [["tab","\t",3],["comma",",",1],["semicolon",";",2]])try{
        const rows=readDelimited(raw,sep,false).filter(r=>r.some(c=>c.trim())),counts=new Map();
        for(const r of rows)if(r.length>1)counts.set(r.length,(counts.get(r.length)||0)+1);
        if(!counts.size)continue;const [width,frequency]=[...counts].sort((a,b)=>b[1]-a[1]||b[0]-a[0])[0];
        candidates.push({id,consistency:frequency/Math.max(1,rows.length),frequency,width,priority});
    }catch{}
    candidates.sort((a,b)=>b.consistency-a.consistency||b.width-a.width||b.frequency-a.frequency||b.priority-a.priority);
    if(candidates.length)return candidates[0].id;
    // If a malformed quoted table cannot be parsed, still diagnose the likely
    // separator rather than silently converting it to a text column.
    const first=raw.split(/\r?\n/,1)[0];return first.includes("\t")?"tab":first.includes(";")?"semicolon":first.includes(",")?"comma":"single";
}
function parseBatchTable(raw,mode="auto",header="header"){
    raw=String(raw??"");if(!raw.trim())throw Error("请从 Excel 或文本表格粘贴数据");if(raw.length>BATCH_MAX_TEXT)throw Error("文本最多支持 "+BATCH_MAX_TEXT+" 字符");
    if(!batchDelimiters.some(x=>x[0]===mode)||!["header","data"].includes(header))throw Error("无效的数据解析选项");
    const cache=batchParseCache;if(cache&&cache.raw===raw&&cache.mode===mode&&cache.header===header)return cache.table;
    const clean=raw.replace(/^\uFEFF/,""),kind=mode==="auto"?detectBatchDelimiter(clean):mode,sep={tab:"\t",comma:",",semicolon:";",single:null}[kind],physical=readDelimited(clean,sep);
    if(!physical.length)throw Error("没有识别到数据");
    const first=header==="header"?physical[0]:null,body=header==="header"?physical.slice(1):physical;
    if(!body.length||body.length>BATCH_MAX_ROWS)throw Error("请提供1–"+BATCH_MAX_ROWS+"行数据（表头不计）");
    const width=Math.max(...physical.map(r=>r.length)),headers=Array.from({length:width},(_,i)=>first?.[i]?.trim()||"列 "+batchColumnName(i)),counts=new Map();
    for(const r of body)if(r.some(c=>c.trim()))counts.set(r.length,(counts.get(r.length)||0)+1);
    const expected=first?first.length:([...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]||width);
    const rows=body.map((r,i)=>({row:i+(first?2:1),cells:Array.from({length:width},(_,j)=>r[j]??""),issue:r.length!==expected?"列数不齐（"+r.length+"/"+expected+"）":""}));
    const table={kind,headers,width,expected,rows,headerIssue:!!first&&first.length!==width};
    batchParseCache={raw,mode,header,table};return table;
}
function parseBatchValue(raw){
    let s=String(raw??"").normalize("NFKC").trim().replace(/−/g,"-");
    if(!s||/^(?:-|—|–|N\/?A|NULL|#N\/A)$/i.test(s))return {kind:"missing"};
    const original=s;let sign=1,explicitSign=false,unit="number",scale=1,wrapped=false;
    if(s.startsWith("(")&&s.endsWith(")")){wrapped=true;sign=-1;s=s.slice(1,-1).trim();}
    const takeSign=()=>{if(/^[+-]/.test(s)){if(explicitSign||wrapped)return false;explicitSign=true;sign=s[0]==="-"?-1:1;s=s.slice(1).trim();}return true;};
    if(!takeSign())return {kind:"text"};
    const currency=/^(CNY|RMB|USD|HKD|EUR|JPY|GBP|TWD|SGD|CAD|AUD|[¥$€£]|人民币)/i,curSuffix=/(CNY|RMB|USD|HKD|EUR|JPY|GBP|TWD|SGD|CAD|AUD|[¥$€£]|人民币|元)$/i;
    const curr=x=>/^(?:CNY|RMB|人民币|元)$/i.test(x)?"CNY":x.toUpperCase();
    const prefix=s.match(currency);if(prefix){unit=curr(prefix[0]);s=s.slice(prefix[0].length).trim();if(!takeSign())return {kind:"text"};}
    const suffix=s.match(curSuffix);if(suffix){if(unit!=="number")return {kind:"text"};unit=curr(suffix[0]);s=s.slice(0,-suffix[0].length).trim();}
    if(/pp$/i.test(s)||s.endsWith("%")){if(unit!=="number")return {kind:"text"};unit=s.endsWith("%")?"%":"pp";s=s.slice(0,unit==="%"?-1:-2).trim();}
    if(/[万亿]$/.test(s)){if(unit==="%"||unit==="pp")return {kind:"text"};scale=s.endsWith("万")?1e4:1e8;s=s.slice(0,-1).trim();}
    // Grouping separators must be real thousands separators, never a decimal comma.
    if(/^[\d,. ]+$/.test(s)&&/[, ]/.test(s)){if(!/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)&&!/^\d{1,3}(?: \d{3})+(?:\.\d+)?$/.test(s))return {kind:"text"};s=s.replace(/[, ]/g,"");}
    if(!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s))return {kind:"text"};
    // Leading-zero identifiers remain text, unless an explicit numeric unit is given.
    if(unit==="number"&&scale===1&&/^0\d+$/.test(original))return {kind:"text"};
    const value=sign*Number(s)*scale/(unit==="%"?100:1);
    if(!Number.isFinite(value)||Math.abs(value)>1e12)return {kind:"invalid",reason:"数值超出范围"};
    return {kind:"number",value,unit};
}
const batchUnitName=u=>u==="number"?"普通数值":u==="%"?"百分比":u==="pp"?"百分点":u==="CNY"?"人民币":u;
function batchValueText(value,unit){
    if(!Number.isFinite(value)||Math.abs(value)>1e15)throw Error("结果超出范围");
    if(unit==="%")return pct(value*100);if(unit==="pp")return formatNumber(value)+"pp";
    if(unit==="CNY")return money(value);if(unit==="number")return formatNumber(value);return formatNumber(value)+" "+unit;
}
function batchOperand(cell,label){const x=parseBatchValue(cell);if(x.kind!=="number")throw Error(label+"列"+(x.kind==="missing"?"为空":x.kind==="invalid"?"数值超出范围":"不是可计算数值"));return x;}
function batchPair(a,b,op){
    const x=a.value,y=b.value,u=a.unit,v=b.unit,same=u===v,num="number",percent="%",pp="pp";
    const ensureEqual=()=>{if(!same)throw Error("单位不一致："+batchUnitName(u)+" / "+batchUnitName(v));};
    const nonZero=()=>{if(y===0)throw Error("B 列为 0");};
    let z,unit;
    if(op==="add"||op==="subtract"){ensureEqual();z=op==="add"?x+y:x-y;unit=u;if(op==="subtract"&&u===percent){z*=100;unit=pp;}}
    else if(op==="ppdiff"){if(![num,percent,pp].includes(u)||![num,percent,pp].includes(v)||((u===pp||v===pp)&&!same))throw Error("百分点差只支持百分点或百分比（裸数按百分数）");z=(u===percent?x*100:x)-(v===percent?y*100:y);unit=pp;}
    else if(op==="multiply"){
        z=x*y;if(u===num&&v===num)unit=num;else if(u===num)unit=v===percent?num:v;else if(v===num)unit=u===percent?num:u;else if(u===percent)unit=v;else if(v===percent)unit=u;else throw Error("两个带单位数值不能直接相乘");
    }else if(op==="divide"){
        nonZero();z=x/y;if(same)unit=num;else if(v===num||v===percent)unit=u;else throw Error("单位不兼容，无法相除");
    }else if(op==="ratio"||op==="growth"){
        ensureEqual();nonZero();if(op==="growth"&&y<0)throw Error("同比/环比需要正对比值");z=x/y-(op==="growth"?1:0);unit=percent;
    }else throw Error("无效运算");
    // Remove negative zero from display without rounding the actual calculation.
    if(Object.is(z,-0))z=0;return {value:z,unit,text:batchValueText(z,unit)};
}
function batchSum(values){let sum=0,c=0;for(const n of values){const y=n-c,t=sum+y;c=(t-sum)-y;sum=t;}return sum;}
// Batch inputs follow the formula library's explicit numeric convention; no implicit unit conversion.
function batchFormulaInput(raw,variable){
    const x=batchOperand(raw,variable.label),u=String(variable.unit||"").normalize("NFKC").trim();
    const declared=u==="%"?"%":u.toLowerCase()==="pp"?"pp":/^(?:元|人民币|RMB|CNY|¥)$/i.test(u)?"CNY":/^(?:USD|HKD|EUR|JPY|GBP|TWD|SGD|CAD|AUD|[$€£])$/i.test(u)?u.toUpperCase():"";
    if(declared&&x.unit!=="number"&&x.unit!==declared&&!(declared==="CNY"&&x.unit==="¥"))throw Error(variable.label+"：单位不一致（"+batchUnitName(x.unit)+" / "+u+"）");
    if(/^[万亿]/.test(u)&&/[万亿]/.test(String(raw)))throw Error(variable.label+"：请先换算为公式单位 "+u+"，再输入裸数");
    return String(x.unit==="%"?roundSafe(x.value*100):x.value);
}
function batchFormulaSnapshot(raw){
    if(!raw)return null;
    const f=validateFormulaTemplate(JSON.parse(raw));
    return {id:f.id,name:f.name,variables:f.variables,outputs:f.outputs,favorite:f.favorite};
}
function batchFormulaMap(raw,f,table){
    let map;try{map=JSON.parse(raw||"[]");}catch{map=[];}
    if(!Array.isArray(map))map=[];
    return f.variables.map((_,i)=>validBatchConstant(map[i])?map[i]:typeof map[i]==="string"&&/^(?:0|[1-9]\d*)$/.test(map[i])&&+map[i]<table.expected?map[i]:"");
}
function batchFormulaAutoMap(f,table){
    if(!table)return f.variables.map(()=>"");
    const key=x=>String(x).normalize("NFKC").trim().toLowerCase();
    return f.variables.map(v=>{const names=new Set([key(v.name),key(v.label),...(v.unit?[key(v.label+"("+v.unit+")"),key(v.name+"("+v.unit+")")]:[])]),matches=table.headers.slice(0,table.expected).map((h,i)=>names.has(key(h))?String(i):null).filter(x=>x!==null);return matches.length===1?matches[0]:"";});
}
function batchFormulaDetail(table,f,map){
    const names=new Set(f.variables.map(v=>v.name)),compiled=f.outputs.map(o=>({o,tokens:compileLibraryExpression(o.expression,names)}));
    let ok=0,partial=0,errors=0,validOutputs=0;const counts=f.outputs.map(()=>0),numeric=[],states=[];
    const detail=table.rows.map(r=>{
        if(r.issue){errors++;numeric.push(compiled.map(()=>null));states.push("error");return [r.row,...r.cells,...compiled.map(()=>"—"),r.issue];}
        const inputs=new Map(f.variables.map((v,i)=>{try{return [v.name,{value:validBatchConstant(map[i])?constantForVariable(map[i],v):batchFormulaInput(r.cells[+map[i]],v)}];}catch(e){return [v.name,{error:e.message}];}})),messages=[],numbers=compiled.map(()=>null);
        const results=compiled.map(({o,tokens},i)=>{try{
            const expr=tokens.map(t=>{if(t.kind!=="variable")return t.value;const v=inputs.get(t.value);if(v.error)throw Error(v.error);return "("+v.value+")";}).join("");
            const value=evaluateExpression(expr);if(value===null||!Number.isFinite(value)||Math.abs(value)>1e15)throw Error("结果超出范围");
            counts[i]++;validOutputs++;numbers[i]={kind:"number",value,unit:o.unit||"number",format:"formula",suffix:o.unit};return formatNumber(value)+o.unit;
        }catch(e){messages.push(o.name+"："+e.message);return "—";}});
        numeric.push(numbers);states.push(!messages.length?"valid":messages.length===compiled.length?"error":"partial");if(!messages.length)ok++;else if(messages.length===compiled.length)errors++;else partial++;
        return [r.row,...r.cells,...results,messages.length?(messages.length===compiled.length?"未计算：":"部分有效：")+messages.join("；"):"有效"];
    });
    return {detail,ok,partial,errors,validOutputs,counts,numeric,states};
}
function batchModel([raw,delimiter,header,op,ai="",bi="",templateRaw="",mapRaw=""]){
    const key=[raw,delimiter,header,op,ai,bi,templateRaw,mapRaw,displayPrefs.decimals,displayPrefs.grouping];if(batchModelCache&&key.every((x,i)=>x===batchModelCache.key[i]))return batchModelCache.model;
    const table=parseBatchTable(raw,delimiter,header),baseHeaders=table.headers,rows=table.rows,invalidShape=rows.filter(r=>r.issue).length,operation=batchOperations.find(x=>x[0]===op);
    if(!operation)throw Error("无效运算");
    const col=x=>/^\d+$/.test(x)&&+x<table.expected?+x:-1,A=col(ai),B=col(bi),inspect=op==="inspect",summary=op==="summary",formula=op==="formula",f=formula?batchFormulaSnapshot(templateRaw):null,map=f?batchFormulaMap(mapRaw,f,table):[],pending=formula?!f||map.some(x=>x===""):!inspect&&(A<0||!summary&&B<0);
    const summaryRows=[["数据行数",rows.length+" 行"],["数据列数",table.width+" 列"],["识别分隔符",batchDelimiters.find(x=>x[0]===table.kind)?.[1]||table.kind],["列数不齐",invalidShape+" 行"],...(table.headerIssue?[["表头","表头列数少于数据，缺失列已用列号命名"]]:[])];
    let headers=["行号",...baseHeaders,"数据状态"],detail=[],ok=0,errors=0,partial=0,validOutputs=0,numeric=[],states=[];
    const sourceRows=()=>rows.map(r=>{const counts={number:0,missing:0,text:0,invalid:0};r.cells.forEach(c=>counts[parseBatchValue(c).kind]++);return [r.row,...r.cells,r.issue||("数值 "+counts.number+" / 文本 "+counts.text+" / 空值 "+counts.missing+(counts.invalid?" / 越界 "+counts.invalid:""))];});
    if(inspect||pending){detail=sourceRows();states=rows.map(r=>r.issue||r.cells.some(c=>parseBatchValue(c).kind==="invalid")?"error":"preview");numeric=rows.map(()=>[]);if(pending)summaryRows.unshift(["计算状态",formula?f?"请完成所有变量的列映射":"请选择公式库模板":"请选择"+(summary?"列 A":"列 A 和列 B")]);}
    else if(summary){
        const parsed=rows.map(r=>{try{if(r.issue)throw Error(r.issue);return {r,x:batchOperand(r.cells[A],"A")};}catch(e){return {r,error:e.message};}});
        const values=parsed.filter(x=>x.x),units=new Set(values.map(x=>x.x.unit)),mixed=units.size>1;
        headers=["行号",...baseHeaders,"识别值","状态"];detail=parsed.map(x=>{if(x.error||mixed){errors++;states.push("error");numeric.push([null]);return [x.r.row,...x.r.cells,x.x?batchValueText(x.x.value,x.x.unit):"—",x.error||"单位混合，未汇总"]; }ok++;states.push("valid");numeric.push([x.x]);return [x.r.row,...x.r.cells,batchValueText(x.x.value,x.x.unit),"有效"];});
        summaryRows.unshift(["有效 / 未计算",ok+" / "+errors+" 行"]);
        if(mixed)summaryRows.unshift(["汇总状态","该列有不同数值单位，未汇总"]);
        else if(values.length){const list=values.map(x=>x.x.value).sort((a,b)=>a-b),unit=values[0].x.unit,sum=batchSum(list),n=list.length,median=(list[Math.floor((n-1)/2)]+list[Math.floor(n/2)])/2;summaryRows.unshift(["合计（有效行）",batchValueText(sum,unit)],["平均值",batchValueText(sum/n,unit)],["中位数",batchValueText(median,unit)],["最小值",batchValueText(list[0],unit)],["最大值",batchValueText(list.at(-1),unit)]);}
        else summaryRows.unshift(["汇总状态","没有可计算数值"]);
    }else if(formula){
        const r=batchFormulaDetail(table,f,map);({detail,ok,partial,errors,validOutputs,numeric,states}=r);
        headers=["行号",...baseHeaders,...f.outputs.map(o=>o.name+(o.unit?" ("+o.unit+")":"")),"状态"];
        summaryRows.unshift(["全部有效 / 部分有效 / 未计算",ok+" / "+partial+" / "+errors+" 行"],["公式模板",f.name],["有效输出",validOutputs+" / "+(rows.length*f.outputs.length)+" 项"],...map.flatMap((x,i)=>{const c=validBatchConstant(x);return c?[[f.variables[i].label+" · 固定值",c.name+" = "+c.value+c.unit]]:[];}),...f.outputs.map((o,i)=>[o.name+" · 有效行",r.counts[i]+" / "+rows.length+" 行"]));
    }else{
        headers=["行号",...baseHeaders,"计算结果","状态"];
        detail=rows.map(r=>{try{if(r.issue)throw Error(r.issue);const result=batchPair(batchOperand(r.cells[A],"A"),batchOperand(r.cells[B],"B"),op);ok++;states.push("valid");numeric.push([{kind:"number",value:result.value,unit:result.unit}]);return [r.row,...r.cells,result.text,"有效"];}catch(e){errors++;states.push("error");numeric.push([null]);return [r.row,...r.cells,"—",e.message];}});
        summaryRows.unshift(["有效 / 未计算",ok+" / "+errors+" 行"],["计算方式",operation[1]],["所选列",batchColumnName(A)+" · "+baseHeaders[A]+" / "+batchColumnName(B)+" · "+baseHeaders[B]]);
    }
    const model={table,summaryRows,headers,detail,inspect:inspect||pending,pending,ok,errors,partial,validOutputs,formula:!!formula,template:f,numeric,states};batchModelCache={key,model};return model;
}
function batchRows(v){return batchModel(v).summaryRows;}
let batchView=null;
function resetBatchSession(){batchView=null;batchParseCache=null;batchModelCache=null;batchColumnSignature=null;batchPendingTemplate=null;batchTemplateNotice="";}
function updateBatchFields(){
    const a=fxInputs();if(a.length!==8)return;
    const raw=a[0].value,del=a[1].value,header=a[2].value,op=a[3].value;let table=null;
    try{table=parseBatchTable(raw,del,header);}catch{}
    if(batchPendingTemplate&&(del!==batchPendingTemplate.delimiter||header!==batchPendingTemplate.header||op!==batchPendingTemplate.op)){batchPendingTemplate=null;batchTemplateNotice="模板配置已调整，请核对映射";}
    let applied=false,resolved=null;
    if(table&&batchPendingTemplate){const t=batchPendingTemplate,m=remapBatchTemplate(t,table);resolved=m;if(op==="formula"){a[6].value=t.formula;a[7].value=JSON.stringify(m);}else{a[4].value=m[0]||"";a[5].value=m[1]||"";}batchPendingTemplate=null;applied=true;batchTemplateNotice=m.some(x=>x==="")?"部分模板列无法唯一匹配，请手动选择":"模板映射已匹配，请核对后使用";}
    const signature=table?JSON.stringify([table.headers,table.expected,header]):null,changed=!applied&&signature!==null&&batchColumnSignature!==null&&signature!==batchColumnSignature;
    for(const i of [4,5]){const el=a[i],prev=applied&&op!=="formula"?resolved[i-4]||"":changed?"":el.value,opts=table?[["","请选择列"],...table.headers.slice(0,table.expected).map((h,j)=>[String(j),batchColumnName(j)+" · "+h.slice(0,80)])]:batchColumnOptions.slice(0,1);
        const current=[...el.options].map(o=>[o.value,o.textContent]);if(JSON.stringify(current)!==JSON.stringify(opts)){el.replaceChildren();for(const [v,h] of opts)el.add(new Option(h,v));}
        el.value=opts.some(x=>x[0]===prev)?prev:"";el.closest(".sheet-row").hidden=!table||op==="inspect"||op==="formula"||i===5&&op==="summary";
        el.dataset.lastValue=el.value;
    }
    // Only a successful parse changes the reference mapping. Invalid transient edits don't silently bind different columns.
    if(op==="formula")updateBatchFormulaPanel(a,table,changed);
    else{if(changed)a[7].value="";extraFields.querySelector(".batch-formula-panel")?.remove();}
    if(signature!==null)batchColumnSignature=signature;
    const notice=extraFields.querySelector(".batch-template-notice");if(notice)notice.textContent=batchPendingTemplate?"已选模板："+batchPendingTemplate.name+" · 粘贴新数据后自动匹配":batchTemplateNotice;
}
function updateBatchFormulaPanel(a,table,changed){
    let panel=extraFields.querySelector(".batch-formula-panel");if(!panel){panel=uiEl("div","batch-formula-panel");extraFields.append(panel);}
    let f=null,library=[],constants=[],notice="";try{constants=readSavedVariables().map(v=>[constantSnapshot(v),v.name+" · "+v.value+v.unit]);}catch(e){notice=e.message;}try{f=batchFormulaSnapshot(a[6].value);}catch(e){notice="公式快照无效："+e.message;}
    try{library=readFormulaLibrary().map(x=>batchFormulaSnapshot(JSON.stringify(x))).filter(Boolean);}catch(e){notice="公式库读取失败："+e.message;}
    if(f&&table&&(changed||(!a[7].value||a[7].value==="[]"))){const old=batchFormulaMap(a[7].value,f,table),auto=batchFormulaAutoMap(f,table);a[7].value=JSON.stringify(auto.map((x,i)=>validBatchConstant(old[i])?old[i]:x));}
    else if(f&&changed)a[7].value="";
    const map=f&&table?batchFormulaMap(a[7].value,f,table):f?f.variables.map(()=>""):[];
    if(f&&table)a[7].value=JSON.stringify(map);
    const identity=x=>JSON.stringify([x.id,x.name,x.variables,x.outputs]),matching=f?library.findIndex(x=>identity(x)===identity(f)):-1;
    const signature=JSON.stringify([a[6].value,table?.headers,table?.expected,library.map(identity),constants,map.filter(x=>validBatchConstant(x)),notice]);
    if(panel.dataset.signature===signature){panel.querySelectorAll("[data-batch-variable]").forEach((el,i)=>{el.value=map[i]||"";});return;}panel.dataset.signature=signature;panel.replaceChildren();
    const row=uiEl("div","batch-formula-row"),sel=uiEl("select","batch-formula-select");sel.setAttribute("aria-label","公式模板");sel.add(new Option("请选择公式",""));
    library.forEach((x,i)=>sel.add(new Option(x.name,String(i))));if(f&&matching<0)sel.add(new Option(f.name+"（历史快照）","snapshot"));
    sel.value=f?matching>=0?String(matching):"snapshot":"";
    sel.onchange=()=>{const selected=sel.value==="snapshot"?f:sel.value===""?null:library[+sel.value];a[6].value=selected?JSON.stringify(selected):"";a[7].value=selected&&table?JSON.stringify(batchFormulaAutoMap(selected,table)):"";calcExtra();};
    row.append(uiEl("span","","公式模板"),sel);panel.append(row);
    if(notice)panel.append(uiEl("p","batch-formula-note",notice));
    if(!f){panel.append(uiEl("p","batch-formula-note",library.length?"选择已保存的公式，复用全部输出指标。":"请先在公式库创建模板。"));return;}
    const output=uiEl("div","batch-formula-outputs");for(const o of f.outputs)output.append(uiEl("div","",o.name+" = "+o.expression+(o.unit?" ["+o.unit+"]":"")));panel.append(output);
    panel.append(uiEl("p","batch-formula-note","变量映射 · 同名列自动匹配，也可选择常用变量作为固定值。默认值不会自动填入。"));
    for(const [i,v] of f.variables.entries()){
        const r=uiEl("div","batch-formula-row"),label=uiEl("span","",v.label+(v.label!==v.name?" ("+v.name+")":"")+(v.unit?" · "+v.unit:"")),m=uiEl("select","batch-formula-select");m.dataset.batchVariable=String(i);m.setAttribute("aria-label","映射 "+v.label);m.add(new Option("请选择列",""));if(table)table.headers.slice(0,table.expected).forEach((h,j)=>m.add(new Option(batchColumnName(j)+" · "+h.slice(0,80),String(j))));for(const [value,label] of constants)m.add(new Option("常量 · "+label,value));if(validBatchConstant(map[i])&&!constants.some(x=>x[0]===map[i])){const c=validBatchConstant(map[i]);m.add(new Option("常量快照 · "+c.name+" · "+c.value+c.unit,map[i]));}m.disabled=!table;m.value=map[i]||"";
        m.onchange=()=>{const next=batchFormulaMap(a[7].value,f,table);next[i]=m.value;a[7].value=JSON.stringify(next);calcExtra();};r.append(label,m);panel.append(r);
    }
    panel.append(uiEl("p","batch-formula-note","与单次公式保持一致：12.5% 输入 12.5，2pp 输入 2；千分位去除，万/亿展开为基础数值。单位为显示口径，不自动换算币种；变量单位为万/亿时请先换算后粘贴。"));
}
/* V0.17.3 — view-only batch analysis, based on unrounded typed outputs. */
const batchTextKey=x=>String(x??"").normalize("NFKC").toLowerCase();
const batchCollator=new Intl.Collator("zh-CN",{numeric:true,sensitivity:"base"});
function batchViewData(model){
    const width=model.table.width,outputCount=model.headers.length-width-2;
    return model.detail.map((cells,i)=>{const source=model.table.rows[i],types=[{kind:"number",value:source.row,unit:"number"},...source.cells.map(parseBatchValue),...Array.from({length:outputCount},(_,j)=>model.numeric[i][j]||{kind:"missing"}),{kind:"text"}];return {i,cells,types,state:model.states[i],shapeIssue:!!source.issue,search:batchTextKey(cells.join("\n"))};});
}
function batchFilteredRows(entries,{query="",state="all",column=-1,direction="asc"}={}){
    const keyword=batchTextKey(query).trim(),out=entries.filter(r=>(state==="all"||state==="issue"&&["partial","error"].includes(r.state)||state===r.state)&&(!keyword||r.search.includes(keyword)));
    if(column<0)return out;
    const rank=t=>t.kind==="number"?0:t.kind==="text"?1:2,sign=direction==="desc"?-1:1;
    return out.sort((a,b)=>{const x=a.types[column],y=b.types[column],r=rank(x)-rank(y);if(r)return r;
        // Keep units separate and missing/invalid values last in both directions.
        if(x.kind==="number"&&y.kind==="number"){const unit=batchCollator.compare(x.unit,y.unit);return unit||sign*(x.value-y.value)||a.i-b.i;}
        if(x.kind==="text"&&y.kind==="text")return sign*batchCollator.compare(String(a.cells[column]),String(b.cells[column]))||a.i-b.i;
        return a.i-b.i;
    });
}
function batchColumnStats(entries,column){
    const groups=new Map();let skipped=0;
    for(const r of entries){const x=r.types[column];if(r.shapeIssue||x?.kind!=="number"){skipped++;continue;}const key=x.unit;if(!groups.has(key))groups.set(key,{type:x,values:[]});groups.get(key).values.push(x.value);}
    return {skipped,groups:[...groups.values()].map(({type,values})=>{const count=values.length,sum=batchSum(values);return {type,count,sum,mean:sum/count,min:Math.min(...values),max:Math.max(...values)};}).sort((a,b)=>batchCollator.compare(a.type.unit,b.type.unit))};
}
function batchStatText(value,type){if(type.format==="formula")return formatNumber(value)+type.suffix;if(type.unit==="%")return pct(value*100);if(type.unit==="pp")return formatNumber(value)+"pp";if(type.unit==="CNY")return money(value);return formatNumber(value)+(type.unit==="number"?"":" "+type.unit);}
function batchCSV(headers,rows){return "\uFEFF"+[headers,...rows].map(r=>r.map(v=>'"'+safeAnalysisCell(v).replace(/"/g,'""')+'"').join(",")).join("\r\n");}
function renderBatchSupplement(values){
    if(!values){batchView=null;toolSupplement.replaceChildren();return;}
    const model=batchModel(values);if(batchView?.model===model&&toolSupplement.querySelector(".batch-detail"))return;
    toolSupplement.replaceChildren();
    const {headers,detail}=model,title=model.inspect?"数据预览":model.formula?"公式批量结果":"批量计算明细",entries=batchViewData(model),view={model,query:"",state:"all",column:-1,direction:"asc",rows:detail};batchView=view;
    let page=0,pageSize=12,filtered=entries,selected=-1,statCol=model.inspect?1:model.table.width+1;
    const section=uiEl("section","loan-detail analysis-detail batch-detail"),head=uiEl("div","detail-head analysis-head"),actions=uiEl("div","analysis-actions"),status=uiEl("span","analysis-status"),controls=uiEl("div","batch-controls"),stats=uiEl("div","batch-stats"),viewport=uiEl("div","schedule-viewport"),table=uiEl("table","schedule-table"),thead=uiEl("thead"),tr=uiEl("tr"),tbody=uiEl("tbody"),pager=uiEl("div","schedule-pager"),pos=uiEl("span","schedule-position"),detailBox=uiEl("div","batch-row-detail"),counts=uiEl("div","batch-view-count");
    status.setAttribute("role","status");counts.setAttribute("aria-live","polite");
    const copy=uiButton("复制表格","detail-action",async()=>{try{await navigator.clipboard.writeText(analysisTSV(headers,view.rows));status.textContent=view.rows.length===detail.length?"已复制全部明细":"已复制筛选明细（"+view.rows.length+" 行）";}catch{status.textContent="无法访问剪贴板，可导出 CSV";}});
    const download=uiButton("导出 CSV","detail-action",()=>{downloadLocalFile("CalcLab-"+title+"-"+todayISO()+".csv",batchCSV(headers,view.rows),"text/csv;charset=utf-8");status.textContent="已发起 CSV 导出（"+view.rows.length+" 行）";});
    actions.append(copy,download);head.append(uiEl("strong","",title),actions);section.append(head,status);
    const allIssues=entries.filter(x=>x.state==="partial"||x.state==="error").length;
    const sel=(label,options)=>{const el=uiEl("select","batch-view-select");el.setAttribute("aria-label",label);options.forEach(([v,t])=>el.add(new Option(t,v)));el.addEventListener("focus",closeToolKeyboard);return el;};
    const label=(name,control)=>{const l=uiEl("label","batch-control");l.append(uiEl("span","",name),control);return l;};
    const search=uiEl("input","batch-query");search.type="text";search.placeholder="搜索任意列或错误原因";search.setAttribute("aria-label","搜索明细");search.maxLength=200;search.enterKeyHint="search";search.addEventListener("focus",closeToolKeyboard);search.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();releaseNativeEditor(extraDialog);}};
    const state=sel("筛选状态",[["all","全部状态"],["issue","异常（含部分有效）"],...(model.inspect?[["preview","结构正常"]]:[["valid","全部有效"],...(model.formula?[["partial","部分有效"]]:[])]),["error",model.inspect?"异常":"未计算"]]);
    const sort=sel("排序列",[["-1","原始顺序"],...headers.map((h,i)=>[String(i),i===0?h:i<=model.table.width?batchColumnName(i-1)+" · "+h:h])]),direction=sel("排序方向",[["asc","升序 ↑"],["desc","降序 ↓"]]);direction.disabled=true;
    const issue=uiButton("异常 "+allIssues+" 行","detail-action",()=>{state.value=state.value==="issue"?"all":"issue";apply();});issue.disabled=allIssues===0;
    const reset=uiButton("重置","detail-action",()=>{search.value="";state.value="all";sort.value="-1";direction.value="asc";apply();});
    const searchRow=uiEl("div","batch-search-row");searchRow.append(search,reset);const tools=uiEl("div","batch-control-grid");tools.append(label("状态",state),issue,label("排序列",sort),label("方向",direction));controls.append(searchRow,tools,counts);section.append(controls);
    const statOptions=model.inspect?headers.slice(1,1+model.table.width).map((h,i)=>[String(i+1),batchColumnName(i)+" · "+h]):headers.slice(1+model.table.width,-1).map((h,i)=>[String(i+model.table.width+1),h]);
    const statSelect=sel("统计列",statOptions);statSelect.value=String(statCol);statSelect.onchange=()=>{statCol=+statSelect.value;drawStats();};
    const statsHead=uiEl("div","batch-stats-head");statsHead.append(uiEl("strong","","筛选结果统计"),statSelect);const statsBody=uiEl("div","batch-stats-body");stats.append(statsHead,statsBody);section.append(stats);
    const size=sel("每页行数",[["12","12 行/页"],["30","30 行/页"],["50","50 行/页"]]);const scrollRow=uiEl("div","batch-table-head");scrollRow.append(uiEl("span","","左右滑动 · 首列固定"),size);section.append(scrollRow);
    viewport.tabIndex=0;viewport.setAttribute("role","region");viewport.setAttribute("aria-label",title+"，可横向滚动");
    const headerCells=headers.map((h,i)=>{const th=uiEl("th");th.scope="col";const b=uiButton(h,"batch-sort-header",()=>{if(+sort.value===i)direction.value=direction.value==="asc"?"desc":"asc";else{sort.value=String(i);direction.value="asc";}apply();},h+" 排序");b.title=h;th.append(b);tr.append(th);return th;});
    thead.append(tr);table.append(thead,tbody);viewport.append(table);section.append(viewport,pager,detailBox);
    const prev=uiButton("‹ 上一页","detail-action",()=>{if(page>0){page--;selected=-1;draw();}}),next=uiButton("下一页 ›","detail-action",()=>{if((page+1)*pageSize<filtered.length){page++;selected=-1;draw();}});pager.append(prev,pos,next);
    function drawStats(){
        statsBody.replaceChildren();const r=batchColumnStats(filtered,statCol);
        statsBody.append(uiEl("p","batch-stat-note","统计全部 "+filtered.length+" 条筛选行 · 有效数值 "+(filtered.length-r.skipped)+" · 排除 "+r.skipped+(r.groups.length>1?" · 按单位分组":"")));
        if(!r.groups.length){statsBody.append(uiEl("p","batch-stat-note","没有可统计的有效数值"));return;}
        for(const g of r.groups){const grid=uiEl("div","batch-stat-grid");if(r.groups.length>1)statsBody.append(uiEl("p","batch-stat-unit",batchUnitName(g.type.unit)+" · "+g.count+" 项"));for(const [name,v] of [["合计",g.sum],["平均值",g.mean],["最小值",g.min],["最大值",g.max]]){const cell=uiEl("div","batch-stat-cell"),value=uiEl("strong","",batchStatText(v,g.type));value.title=value.textContent;cell.append(uiEl("span","",name),value);grid.append(cell);}statsBody.append(grid);}
        if(r.groups.some(g=>g.type.unit==="%"||g.type.unit==="pp"))statsBody.append(uiEl("p","batch-stat-note","比率合计和平均值仅为逐行算术统计，不代表整体加权比率。"));
    }
    function drawDetail(){
        detailBox.replaceChildren();detailBox.hidden=selected<0;if(selected<0)return;const row=entries[selected],h=uiEl("div","batch-row-head");h.append(uiEl("strong","","原始第 "+row.cells[0]+" 行"),uiButton("关闭","detail-action",()=>{selected=-1;draw();}));detailBox.append(h);
        row.cells.slice(1).forEach((v,i)=>{const l=uiEl("div","batch-row-value");l.append(uiEl("span","",headers[i+1]),uiEl("strong",i===row.cells.length-2&&(row.state==="error"||row.state==="partial")?"batch-warning":"",String(v)||"（空）"));detailBox.append(l);});
    }
    function draw(){
        tbody.replaceChildren();headerCells.forEach((th,i)=>{const active=view.column===i;th.setAttribute("aria-sort",active?(view.direction==="asc"?"ascending":"descending"):"none");th.classList.toggle("batch-sort-active",active);});
        for(const r of filtered.slice(page*pageSize,page*pageSize+pageSize)){const row=uiEl("tr",r.state==="partial"||r.state==="error"?"batch-issue-row":"");row.classList.toggle("batch-selected-row",selected===r.i);
            r.cells.forEach((v,j)=>{const td=uiEl("td","",j===0?"":String(v));td.title=String(v);if(j===0){const b=uiButton(String(v),"batch-row-number",()=>{selected=selected===r.i?-1:r.i;draw();if(selected>=0)detailBox.scrollIntoView({block:"nearest"});},"查看第 "+v+" 行");b.setAttribute("aria-expanded",String(selected===r.i));td.append(b);}if(j===r.cells.length-1)td.classList.add(r.state==="valid"?"batch-ok":r.state==="preview"?"batch-neutral":"batch-warning");row.append(td);});tbody.append(row);}
        if(!filtered.length){const row=uiEl("tr"),td=uiEl("td","batch-empty","无匹配行");td.colSpan=headers.length;row.append(td);tbody.append(row);}
        pos.textContent=(filtered.length?page+1:0)+" / "+Math.max(1,Math.ceil(filtered.length/pageSize))+" · "+filtered.length+" 行";prev.disabled=page===0;next.disabled=(page+1)*pageSize>=filtered.length;drawDetail();
    }
    function apply(){view.query=search.value;view.state=state.value;view.column=+sort.value;view.direction=direction.value;direction.disabled=view.column<0;filtered=batchFilteredRows(entries,view);view.rows=filtered.map(r=>r.cells);page=0;selected=-1;status.textContent="";copy.disabled=download.disabled=!filtered.length;issue.setAttribute("aria-pressed",String(state.value==="issue"));counts.textContent="显示 "+filtered.length+" / "+detail.length+" 行 · "+(filtered.length===detail.length?"复制/导出全部行":"复制/导出筛选行")+"（不限当前页）";drawStats();draw();}
    search.oninput=apply;state.onchange=apply;sort.onchange=apply;direction.onchange=apply;size.onchange=()=>{pageSize=+size.value;page=0;selected=-1;draw();};apply();toolSupplement.append(section);
}

const proConfigs={
 batch:{title:"表格批量计算",hint:"复制 Excel / CSV 多行多列到下方；自动识别制表符、逗号或分号，单列千位逗号请选单列。最多500行、30列、64000字符。首行是否为表头可选；按所选列和公式逐行计算，空值/文本不当作0。百分号转比例，pp独立，币种不自动换算。",fields:[{...paste("粘贴表格（Excel / CSV）",batchExample),maxLength:BATCH_MAX_TEXT+1,example:batchExample},choice("分隔符",batchDelimiters),choice("首行",[["header","包含表头"],["data","首行是数据"]]),choice("计算方式",batchOperations),choice("列 A（当前 / 分子）",batchColumnOptions,""),choice("列 B（对比 / 分母）",batchColumnOptions,""),{label:"公式快照",type:"hidden",value:"",optional:true},{label:"变量映射",type:"hidden",value:"",optional:true}],calc:batchRows},
 metricBatch:{title:"批量指标变化",hint:"每行名称、对比值、当前值；自动识别 % 与 pp（如 48% 或 -1.2pp），另一侧裸数按同单位理解；或手选统一单位。不含表头。含千位逗号时用 Excel 制表符分列。",fields:[choice("指标单位",[["auto","自动识别"],["%","百分比"],["pp","百分点"],["number","普通数值"]]),paste("指标 / 对比 / 当前","流量QC\t45%\t48%\n收益率QC差\t-1.2pp\t-0.8pp\nDAU\t200000\t210000")],calc:metricBatchRows},
 aa:{title:"AA 对照桶检验",hint:"每行：对照桶名称、转化人数、样本量（2–12桶），独立双侧比例检验；原始 p 值与 Holm 校正值。未发现显著差异不等于等效。",fields:[paste("对照桶 / 转化人数 / 样本量","C\t1000\t10000\nD\t1020\t10000\nE\t980\t10000"),alphaChoice()],calc:aaRows},
 increment:{title:"AB 实验增量 / ROI",hint:"对照组按实验组样本量标准化。指标量可为可加总事件数；收益填写同口径总收益。增量 ROI = 增量收益 ÷ 实际补贴成本；估算不代表显著性或因果保证。",fields:[number("实验组样本量"),number("对照组样本量"),number("实验组指标量"),number("对照组指标量"),number("实验组总收益","元","0"),number("对照组总收益","元","0"),number("实际补贴成本","元","0")],calc:incrementRows},
 cagr:{title:"CAGR 复合增长率",hint:"适用正起始值、非负期末值，按复合年增长计算。",fields:[number("起始值"),number("期末值"),number("时间跨度","年","1")],calc:cagrRows},
 weighted:{title:"加权平均",hint:"每行：数值、权重；不含表头，权重无需合计为1。",fields:[paste("数值 / 权重","10\t100\n20\t200")],calc:weightedRows},
 goal:{title:"目标反推",hint:"固定一个分子或分母，反推达到目标比率所需的另一项；整数模式分子向上、分母向下取整。",fields:[choice("反推方向",[["numerator","固定分母，反推分子"],["denominator","固定分子，反推分母"]]),number("当前分子"),number("当前分母"),number("目标比率","%"),choice("取整方式",[["decimal","保留小数"],["integer","按整数"]])],calc:goalRows},
 roi:{title:"ROI 投入产出比",hint:"ROI = 收益 ÷ 投入。增量 ROI 请填实验测算的增量收益与实际补贴成本，不使用全量收益。",fields:[number("收益（或增量收益）"),number("投入（或实际补贴成本）")],calc:roiRows},
 margin:{title:"毛利率 / 净利率",hint:"净利仅按所填成本和其他费用计算；税费若适用须自行计入。",fields:[number("收入"),number("直接成本"),number("其他成本及费用","","0")],calc:marginRows},
 tgi:{title:"TGI 指数",hint:"TGI = 样本占比 ÷ 基准占比 × 100；100 为基准。QC 与转化率仍可使用占比工具。",fields:[number("样本特征人数"),number("样本总人数"),number("基准特征人数"),number("基准总人数")],calc:tgiRows},
 funnel:{title:"漏斗转化",hint:"每行：阶段、人数；同批用户、按漏斗顺序、不含表头。",fields:[paste("阶段 / 人数","曝光\t10000\n详情\t5000\n下单\t1000")],calc:funnelRows},
 chain:{title:"乘法链贡献拆解",hint:"每行：因子、对比值、当前值，最多8因子。Shapley 平均分配交互项；百分比模式输入100或100%代表100%；普通数值模式识别百分号并转成小数（如45%=0.45）；pp不能作为因子。",fields:[choice("因子/结果单位",[["percent","百分比（贡献 pp）"],["number","普通数值"]]),paste("因子 / 对比 / 当前","流量QC\t45\t48\n转化QC\t120\t122\n单间夜QC\t95\t96"),...periodFields()],calc:chainRows},
 structure:{title:"值影响 / 结构影响",hint:"每行：组名、对比分子、对比分母、当前分子、当前分母；总体从分子分母重算，中点法分解。缺失组借对侧比率，变化计入结构影响。",fields:[paste("分组分子分母","新客\t100\t1000\t150\t1200\n老客\t200\t1000\t240\t1100"),...periodFields()],calc:structureRows},
 ratio:{title:"分子 / 分母贡献",hint:"分子与分母变化按两种顺序平均（Shapley），两项贡献加总等于整体波动。",fields:[choice("比率单位",[["percent","百分比（贡献 pp）"],["number","普通数值"]]),number("对比分子"),number("对比分母"),number("当前分子"),number("当前分母"),...periodFields()],calc:ratioRows},
 ab:{title:"AB 转化率显著性",hint:"独立随机实验、双侧检验；大样本两比例Z，小样本Fisher精确检验。差值CI为Newcombe-Wilson。未做多重检验校正或序贯检验。",fields:[number("实验组转化人数"),number("实验组样本量"),number("对照组转化人数"),number("对照组样本量"),alphaChoice()],calc:abRows},
 abmean:{title:"AB 均值显著性",hint:"独立两组 Welch t 检验，输入样本标准差（非标准误）；小样本需近似正态，未做多重检验校正。",fields:[number("实验组样本量"),number("实验组均值"),number("实验组样本标准差"),number("对照组样本量"),number("对照组均值"),number("对照组样本标准差"),alphaChoice()],calc:abMeanRows},
 sample:{title:"AB 样本量 / MDE",hint:"两组等量、独立、双侧正态近似，检测正向转化率提升；不适用序贯、聚类或多组校正。",fields:[choice("计算方式",[["sample","所需样本量"],["mde","反推 MDE"]]),number("基准转化率","%"),number("目标绝对提升","pp"),number("每组样本量"),alphaChoice(),choice("统计功效",[["0.8","80%"],["0.9","90%"],["0.95","95%"]])],calc:sampleRows},
 stats:{title:"描述统计 / 异常值",hint:"粘贴数值，支持换行、逗号和空格；分位数线性插值。3σ 使用总体标准差；IQR 为1.5倍四分位距，仅为异常筛查。",fields:[paste("数据列","10\n12\n13\n15\n100"),choice("异常值口径",[["iqr","1.5 × IQR"],["sigma","3σ"]])],calc:statsRows},
 correlation:{title:"相关性 / 线性回归",hint:"每行：X、Y，不含表头；计算 Pearson r 与带截距的一元线性回归，相关不等于因果。",fields:[paste("X / Y","1\t2\n2\t4\n3\t6")],calc:correlationRows}
};
function renderProSupplement(key,values){if(key==="batch"){renderBatchSupplement(values);return;}toolSupplement.replaceChildren();if(!values)return;const v=values;switch(key){
 case "funnel":renderAnalysisTable("漏斗明细",["阶段","人数","阶段转化率","整体转化率","流失量"],funnelTable(v[0]));break;
 case "chain":case "structure":case "ratio":{const r=contributionDetail(key,v);renderAnalysisTable(r.title,r.headers,r.table,"贡献合计等于总体波动；图示按绝对贡献取前8项。",{effects:r.effects,rate:r.rate});break;}
 case "metricBatch":renderAnalysisTable("批量指标变化",["指标","当前值","对比值","绝对变化","相对变化"],metricBatchTable(v));break;
 case "aa":renderAnalysisTable("AA 两两对比",["对照桶A","对照桶B","A 转化率","B 转化率","绝对 Lift","相对 Lift","原始 p 值","Holm p 值","显著性"],aaTable(v),"Holm 校正控制本次所有两两比较的家族错误率。");break;
 case "shoppingCompare":{const r=shoppingComparison(v[0]);renderAnalysisTable("购物方案对比",["方案","实付金额","实得数量","折算单价","单位价差"],r.data.map(x=>[x.name,money(x.paid),formatNumber(x.qty),money(x.unit),money(x.unit-r.best)]));break;}
 case "ab":{const r=abConversion(v),sig=r.pv===null?"未检验":pText(r.pv)+" "+(r.pv<r.alpha?"✅":"❌");renderAnalysisTable("AB 实验结果",["指标","实验组","对照组","Lift(绝对)","Lift(相对)","显著性"],[["样本量",formatNumber(v[1]),formatNumber(v[3]),"—","—","—"],["转化人数",formatNumber(v[0]),formatNumber(v[2]),"—","—","—"],["转化率",pct(r.p*100),pct(r.q*100),signed(r.d*100,"pp"),r.q?signed(r.d/r.q*100,"%"):"—",sig]]);break;}
 case "abmean":{const r=abMeanRows(v);renderAnalysisTable("AB 均值实验结果",["指标","实验组","对照组","Lift(绝对)","Lift(相对)","显著性"],[["样本量",formatNumber(v[0]),formatNumber(v[3]),"—","—","—"],["样本标准差",formatNumber(v[2]),formatNumber(v[5]),"—","—","—"],["均值",formatNumber(v[1]),formatNumber(v[4]),r[0][1],r[1][1],r[2][1]]]);break;}
 case "stats":{const r=statsData(v);if(r.outliers.length)renderAnalysisTable("异常值明细",["序号","数值"],r.outliers.map((x,i)=>[i+1,formatNumber(x)]));break;}
}}
const proDetailKeys=["batch","funnel","chain","structure","ratio","stats","metricBatch","aa","ab","abmean","shoppingCompare"];

const extraConfig={
 ...proConfigs,...timezoneConfigs(),
 multiDiscount:{title:"多件折扣 / 买赠",hint:"按完整活动组计优惠，剩余购买件原价。第二件半价：2件成组、1件50%；买2赠1：2件成组、0优惠件、赠1件。优惠券最后扣减，赠品须为同商品。",fields:[number("商品单价","元"),number("购买件数（不含赠品）","件","2"),number("每组购买件数","件","2"),number("每组优惠件数","件","1"),number("优惠件支付比例","%","50"),number("每组赠品件数","件","0"),number("额外优惠券","元","0")],calc:multiDiscountRows},
 shoppingCompare:{title:"购物方案对比",hint:"每行：方案名、实际支付总额、实得数量；相同商品和数量单位比较，实得数量含赠品。",fields:[paste("方案 / 实付金额 / 实得数量","第二件半价\t150\t2\n买2赠1\t200\t3")],calc:shoppingCompareRows},
 metric:{title:"同比 / 环比",hint:"绝对变化 = 本期 − 对比期；相对变化 = 绝对变化 ÷ 对比期。百分比指标的绝对变化使用 pp。",fields:[choice("对比方式",[["mom","环比"],["yoy","同比"],["normal","普通对比"]]),number("本期","%",""),number("上期","%",""),choice("指标类型",[["percent","百分比 %"],["number","普通数值"],["currency","金额 元"]])],calc:([mode,a,b,type])=>{const d=a-b,rel=b===0?null:d/b*100,abs=type==="percent"?signed(d,"pp"):type==="currency"?signed(d," 元"):((d>0?"+":"")+formatNumber(d));return [["绝对变化",abs],["相对变化",rel===null?"无法计算（对比期为 0）":signed(rel,"%")],["结果描述",modeNames[mode]+(d===0?"持平":d>0?"提升 ":"下降 ")+(d===0?"":abs.replace(/^[+-]/,""))+(rel===null?"；对比期为 0":"，相对变化 "+signed(rel,"%"))]];}},
 workdays:{title:"工作日计算",hint:"含首尾。中国大陆 2026–2027 年官方放假及补班日已内置；其他年份请选择普通周一至周五。",fields:[date("开始日期"),date("结束日期"),choice("工作日口径",[["official","中国大陆官方调休"],["weekdays","周一至周五"]])],calc:([a,b,mode="official"])=>{if(mode==="weekdays"){const r=weekdayRange(a,b);return [["工作日",r.weekdays+" 天"],["周末",r.weekends+" 天"],["总天数（含首尾）",r.total+" 天"]];}const r=officialWorkdayRange(a,b);return [["工作日",r.work+" 天"],["休息日",r.holidays+r.weekends+" 天"],["官方假期（含周末）",r.holidays+" 天"],["普通周末",r.weekends+" 天"],["调休补班（已计入工作日）",r.makeup+" 天"],["总天数（含首尾）",r.total+" 天"]];}},
 lunar:{title:"公历 / 农历转换",hint:"支持公历 1900-01-31 至 2100-12-31；生肖与农历年干支以春节为界，日干支按民用日历，不是八字排盘。",fields:[choice("转换方向",[["solar","公历 → 农历"],["lunar","农历 → 公历"]]),date("公历日期"),number("农历年份","年",()=>String(new Date().getFullYear())),choice("农历月份",lunarMonthNames.map((m,i)=>[String(i+1),m+"月"])),choice("农历日期",Array.from({length:30},(_,i)=>[String(i+1),lunarDayName(i+1)])),choice("是否闰月",[["no","非闰月"],["yes","闰月"]])],calc:lunarCalendarRows},
 timediff:{title:"时间间隔",hint:"按同一时区的钟表时间相减；支持跨日，不计夏令时变化。",fields:[date("开始日期"),{label:"开始时间",type:"time",value:"09:00"},date("结束日期"),{label:"结束时间",type:"time",value:"18:00"}],calc:([a,t,b,u])=>{const n=civilMinutes(b,u)-civilMinutes(a,t);if(n<0)throw Error("结束时间不能早于开始时间");return [["时间间隔",Math.floor(n/1440)+" 天 "+Math.floor(n%1440/60)+" 小时 "+n%60+" 分"],["总小时",formatNumber(n/60)+" 小时"],["总分钟",formatNumber(n)+" 分钟"]];}},
 splitbill:{title:"AA 分账",hint:"按分均摊，不能整除时由部分人多付 0.01 元，确保合计等于账单。",fields:[number("账单总额","元"),number("分摊人数","人","2")],calc:([total,p])=>{const r=splitPayment(total,p);return [["每人约付",money(total/p)],...(r.remainder?[["多付 1 分的人",r.remainder+" 人 × "+money((r.base+1)/100)],["其余人",p-r.remainder+" 人 × "+money(r.base/100)]]:[["每人实付",money(r.base/100)]]),["账单合计",money(total)]];}},
 fuel:{title:"油耗 / 油费",hint:"以行驶里程和实际加油量计算平均油耗；油价为手动输入。",fields:[number("行驶里程","km"),number("消耗油量","L"),number("油价","元/L")],calc:([km,l,p])=>{validAmount(km,l,p);if(km<=0)throw Error("行驶里程须大于 0");return [["百公里油耗",formatNumber(l/km*100)+" L/100km"],["总油费",money(l*p)],["每公里油费",money(l*p/km)]];}},
 electric:{title:"用电量 / 电费",hint:"假设设备恒定功率；电费按单一电价估算，不含阶梯与峰谷电价。",fields:[number("设备功率","W"),number("每日使用","小时","1"),number("使用天数","天","30"),number("电价","元/度")],calc:([w,h,d,p])=>{validAmount(w,h,d,p);if(h>24)throw Error("每日使用时间不能超过24小时");const k=w*h*d/1000;return [["总电费",money(k*p)],["总用电量",formatNumber(k)+" 度"],["日均用电",formatNumber(w*h/1000)+" 度"]];}},
 unitprice:{title:"商品单位价对比",hint:"两件商品使用相同数量单位（例如都用克、毫升或件），单位价格越低越划算。",fields:[number("商品 A 总价","元"),number("商品 A 数量"),number("商品 B 总价","元"),number("商品 B 数量")],calc:([a,qa,b,qb])=>{validAmount(a,qa,b,qb);if(qa<=0||qb<=0)throw Error("商品数量须大于 0");const x=a/qa,y=b/qb,d=Math.abs(x-y),same=Math.abs(x-y)<=Number.EPSILON*Math.max(1e-12,x,y)*4;return [["更划算",same?"两者相同":x<y?"商品 A":"商品 B"],["A 单位价",formatNumber(x)+" 元"],["B 单位价",formatNumber(y)+" 元"],["单位价差",formatNumber(d)+" 元"],["相对便宜",same?"0%":pct(d/Math.max(x,y)*100)]];}},
 shopping:{title:"满减 / 叠加折扣",hint:"先算商品折扣，再判断满减门槛，最后扣现金券；不模拟平台特殊优惠规则。",fields:[number("商品总原价","元"),number("商品折扣","%","100"),number("满减门槛","元","0"),number("满减金额","元","0"),number("额外优惠券","元","0")],calc:([p,d,threshold,off,coupon])=>{validAmount(p,d,threshold,off,coupon);if(d>100)throw Error("折扣应为 0–100%");const original=cents(p),discounted=Math.round(original*d/100),reduction=discounted>=cents(threshold)?Math.min(discounted,cents(off)):0,paid=Math.max(0,discounted-reduction-cents(coupon));return [["最终实付",money(paid/100)],["优惠合计",money((original-paid)/100)],["满减优惠",money(reduction/100)],["实际折扣",original?pct(paid/original*100):"—"]];}},
 deposit:{title:"存款利息",hint:"固定年利率；单利按年数比例，复利假设每整年结息、尾期按单利。不含税费、提前支取。",fields:[number("本金","元"),number("年利率","%"),number("存期","月","12"),choice("计息方式",[["simple","单利"],["compound","按年复利"]])],calc:([p,r,n,mode])=>{validAmount(p,r,n);if(!Number.isInteger(n)||n<1||n>1200||r>100)throw Error("期限须为1–1200个月，年利率0–100%");const rate=r/100,y=Math.floor(n/12),t=n%12/12,interest=mode==="compound"?p*(Math.expm1(y*Math.log1p(rate))+(1+rate)**y*rate*t):p*rate*n/12;if(!Number.isFinite(interest)||interest>1e18)throw Error("结果超出计算范围");return [["预计利息",money(interest)],["本息合计",money(p+interest)]];}},
 exchange:{title:"汇率换算",hint:"手动输入或主动获取 Frankfurter 每日参考价，支持离线缓存；不含手续费，不是实时成交价。",fields:[choice("原币",fxCurrencies),choice("目标币",fxCurrencies,"USD"),number("原币金额"),number("汇率（目标币 / 原币）")],calc:exchangeRows},
 position:{title:"持仓 / 补仓成本",hint:"原持仓成本应已包含此前交易费用。目标反推按交易单位向上取整，价格与费用均为手动假设。",fields:[choice("计算方式",[["add","补仓后成本"],["target","反推目标成本"]]),number("原持仓数量"),number("原平均成本","元"),number("补仓价格","元"),number("补仓数量"),number("补仓手续费","元","0"),number("目标平均成本","元"),number("最小交易数量","份","100")],calc:positionRows},
 breakeven:{title:"盈亏平衡价",hint:"成本含买入费用；卖出费用按佣金与最低佣金取较大值，再加其他费率和固定费。实际成交需满足市场报价单位。",fields:[number("持仓数量"),number("平均成本","元"),number("卖出佣金率","%","0.025"),number("最低佣金","元","5"),number("其他卖出费率","%","0"),number("固定卖出费","元","0"),number("预计卖出价格（选填）","元","0")],calc:breakEvenRows},
 grid:{title:"网格收益测算",hint:"等差或等比网格；假设每格由下档买入、上档卖出一次。不预测触发次数、滑点、成交或未来收益。",fields:[number("价格下限","元"),number("价格上限","元"),number("网格数量","格","10"),choice("网格方式",[["linear","等差"],["ratio","等比"]]),number("每格交易数量","份","100"),number("最小报价单位","元","0.001"),number("双边佣金率（每边）","%","0.025"),number("每边最低佣金","元","5"),number("其他卖出费率","%","0")],calc:gridRows},
 investment:{title:"投资收益率",hint:"假设只有初始投入及期末价值，期间分红按期末现金计；费用不重复计入。存在中途申赎请使用 IRR；年化按365天。",fields:[number("初始投入","元"),number("期末持仓/变现价值","元"),number("期间现金分红","元","0"),number("未计入的费用","元","0"),number("持有天数","天","365")],calc:investmentRows},
 gap:{title:"完成率 / 缺口率",hint:"缺口率 =（目标 − 实际）÷ 目标",fields:[number("实际值"),number("目标值")],calc:([a,b])=>{if(b<=0)throw Error("目标值必须大于 0");return [["差值",formatNumber(a-b)],["完成率",pct(a/b*100)],[a>b?"超额值":"缺口值",formatNumber(Math.abs(a-b))],[a>b?"超额率":"缺口率",pct(Math.abs(a-b)/b*100)]];}},
 share:{title:"占比 / 转化率 / QC",hint:"A ÷ B，结果按百分比显示",fields:[number("A（部分 / Q）"),number("B（整体 / C）")],calc:([a,b])=>{if(b===0)throw Error("分母不能为 0");return [["比率",pct(a/b*100)],["倍数",formatNumber(a/b)]];}},
 dateadd:{title:"日期加减",hint:"按自然日计算，正数向后、负数向前",fields:[date("起始日期"),number("加减天数","天","0")],calc:([d,n])=>{if(!Number.isInteger(n))throw Error("请输入整数天数");const x=days(d)+n;return [["结果日期",iso(x)],["星期",new Date(x*86400000).toLocaleDateString("zh-CN",{weekday:"long",timeZone:"UTC"})]];}},
 datediff:{title:"日期间隔 / 距今",hint:"默认结束日为今天；不含起始日，按自然日相减",fields:[date("起始日期"),date("结束日期")],calc:([a,b])=>{const d=days(b)-days(a);return [["日期差",d+" 天"],[d<0?"距离起始日还有":"相隔",Math.abs(d)+" 天"],["包含首尾两日",Math.abs(d)+1+" 天"]];}},
 year:{title:"年度进度",hint:"按完整自然日计算进度，不含所选日期当天",fields:[date("日期")],calc:([d])=>{const y=Number(d.slice(0,4)),start=days(y+"-01-01"),end=days((y+1)+"-01-01"),n=days(d)-start,len=end-start;return [["今年第几天",(n+1)+" / "+len],["已完整过去",n+" 天"],["今年剩余（不含当天）",(len-n-1)+" 天"],["年度进度",pct(n/len*100)]];}},
 age:{title:"年龄 / 生日",hint:"按公历周岁计算；2 月 29 日生日在非闰年按 2 月 28 日计算倒计时。",fields:[date("出生日期",""),date("计算日期")],calc:([birth,now])=>{if(days(birth)>days(now))throw Error("出生日期不能晚于计算日期");const y=+now.slice(0,4),by=+birth.slice(0,4),m=+birth.slice(5,7),d=+birth.slice(8,10);const birthday=year=>iso(Date.UTC(year,m-1,Math.min(d,new Date(Date.UTC(year,m,0)).getUTCDate()))/86400000);let next=birthday(y),age=y-by-(now<next?1:0);if(next<now)next=birthday(y+1);return [["周岁",age+" 岁"],["精确年龄",(()=>{const a=preciseAge(birth,now);return a.years+" 岁 "+a.months+" 个月 "+a.days+" 天";})()],["出生至今",days(now)-days(birth)+" 天"],["下次生日",next],["生日倒计时",days(next)-days(now)+" 天"]];}},
 loan:{title:"贷款计算器",hint:"按月还款、固定年利率、无其他费用。有效年化 = (1 + 月利率)¹² − 1；明细按未舍入金额计算，展示保留2位小数。",fields:[number("贷款金额","元"),number("贷款期限","月"),number("年利率","%"),choice("还款方式",[["annuity","等额本息"],["principal","等额本金"]])],calc:([p,n,a,m])=>{const r=loanValues(p,n,a,m);return [["总利息",money(r.interest)],["总计还款",money(r.total)],[m==="principal"?"首月应还":"每月应还",money(r.first)],...(m==="principal"?[["末月应还",money(r.last)]]:[]),["有效年化",pct(r.ear)]];}},
 prepayment:{title:"提前还贷",hint:"假设在第K期正常还款后立即提前偿还本金，利率不变，无日计息。缩短期限时，等额本息保持原月供，等额本金保持原每期本金；结果为模型估算，实际以贷款合同为准。",fields:[number("原贷款金额","元"),number("原贷款期限","月"),number("年利率","%"),choice("原还款方式",[["annuity","等额本息"],["principal","等额本金"]]),number("已还期数","月","0"),number("提前偿还本金","元"),choice("还款方案",[["reduce","期限不变，降低月供"],["shorten","月供/本金不变，缩短期限"],["full","全部结清"]]),number("提前还款手续费","元","0")],calc:prepaymentRows},
 reverse:{title:"反推贷款利率",hint:"固定等额月供，按期末现金流反推。到账时另付费用与每月服务费分别填写；已扣在净到账金额中的费用请勿重复填写。实际年化为月 IRR 复利12期。",fields:[number("实际到账本金","元"),number("贷款期限","月"),number("每月还款","元"),number("到账时另付费用","元","0"),number("每月另付费用","元","0")],calc:reverseLoanRows},
 irr:{title:"IRR / 实际年化",hint:"首笔为期初现金流，后续每一笔为等间隔期末现金流。支出为负、收入为正；缺失期填0。可按换行、逗号或空格分隔，支持一次正负符号变化的现金流，不将多解场景强行输出单一结果。",fields:[choice("现金流间隔",[["monthly","每月"],["quarterly","每季度"],["annual","每年"],["weekly","每周（52期/年）"]]),{label:"现金流（期初 → 各期末）",type:"textarea",value:"",placeholder:"例如：-10000\n3000\n4000\n5000"}],calc:irrRows},
 discount:{title:"折扣计算器",hint:"输入原价与折扣百分比，例如 80% 即 8 折。",fields:[number("原价","元"),number("折扣","%","80")],calc:([p,d])=>{if(p<0||d<0||d>100)throw Error("原价不能为负，折扣应在 0–100%");return [["折后价",money(p*d/100)],["优惠金额",money(p*(1-d/100))],["折数",formatNumber(d/10)+" 折"]];}},
 discountReverse:{title:"反推折扣",hint:"折扣 = 支付价 ÷ 原价；优惠率 = 1 − 折扣。",fields:[number("支付价","元"),number("原价","元")],calc:([paid,original])=>{if(original<=0||paid<0||paid>original)throw Error("原价须大于 0，支付价须在 0 至原价之间");const r=paid/original;return [["折数",formatNumber(r*10)+" 折"],["折扣比例",pct(r*100)],["优惠率",pct((1-r)*100)],["优惠金额",money(original-paid)]];}},
 countdown:{title:"倒计时 / 纪念日",hint:"设备当地时间。周末与下班计入 2026–2027 官方调休，其他年份按普通周末；生日和纪念日公历每年重复，支持农历生日、重复周期。公历或农历月末不足时按当月末；闰月生日遇无该闰月年份按普通月。",fields:[choice("事件类型",[["weekend","周末"],["offwork","下班"],["holiday","下个节假日"],["birthday","生日（公历）"],["lunarBirthday","生日（农历）"],["anniversary","纪念日"],["custom","自定义"]]),{label:"名称（选填）",type:"text",value:"",optional:true},date("日期"),{label:"时间",type:"time",value:"18:00"},choice("选择节假日",[["nearest","最近的节假日"],...holidayStarts.map(([d,n])=>[d,d.slice(0,4)+" "+n+" · "+d.slice(5)])]),choice("重复周期",Object.entries(repeatNames)),choice("农历生日月份",lunarMonthNames.map((m,i)=>[String(i+1),m+"月"])),choice("农历生日日期",Array.from({length:30},(_,i)=>[String(i+1),lunarDayName(i+1)])),choice("闰月生日",[["no","非闰月"],["yes","优先闰月"]])],calc:values=>countdownRows(values)},
 life:{title:"人生旅程",hint:"参考年龄可自行调整，仅是时间进度假设，不代表预期寿命。按公历自然日计算，里程碑均为时间节点，不代表成长发育标准。",fields:[date("出生日期",""),number("参考年龄","岁","80"),{label:"名称",type:"text",value:"",optional:true}],calc:([birth,target])=>{const r=lifeData(birth,target);return [["当前年龄",r.age+" 周岁"],["已经历",r.elapsed+" 天"],["精确年龄",(()=>{const a=preciseAge(birth,todayISO());return a.years+" 岁 "+a.months+" 个月 "+a.days+" 天";})()],["人生周数",Math.floor(r.elapsed/7)+" 周 "+r.elapsed%7+" 天"],["参考目标日期",r.target],["人生进度",pct(r.ratio*100)],["距离参考目标",r.remaining+" 天"],["下次生日",r.nextBirthday],["生日倒计时",r.birthdayDays+" 天"]];}},
 rmb:{title:"人民币大写",hint:"支持非负人民币金额，最多12位整数、2位小数。",fields:[{label:"金额",type:"number",unit:"元",value:"",raw:true}],calc:([raw])=>[["人民币大写",rmbUpper(raw)]]},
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
        const a=animateGesture(toolKeyboard,{height,pad,y:0,opacity:1},{height:0,pad:0,y:12,opacity:0},{duration:230});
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
    releaseNativeEditor(extraDialog);
    if(activeToolInput!==inp){activeToolInput=inp;replaceToolInput=true;}
    extraFields.querySelectorAll(".sheet-row.active").forEach(x=>x.classList.remove("active"));
    inp.closest(".sheet-row").classList.add("active");
    const wasHidden=toolKeyboard.hidden||toolKeyboard.inert,oldH=toolKeyboard.hidden?0:toolKeyboard.getBoundingClientRect().height;
    if(wasHidden){
        stopKeyboardMotion();toolKeyboard.hidden=false;toolKeyboard.inert=false;
        const height=toolKeyboard.offsetHeight,pad=parseFloat(getComputedStyle(toolKeyboard).paddingTop)||0;
        const a=animateGesture(toolKeyboard,{height:oldH,pad:oldH?pad:0,y:14,opacity:oldH?1:.5},{height,pad,y:0,opacity:1},{duration:270});
        keyboardMotion=a;if(a)a.onfinish=()=>{if(keyboardMotion===a){keyboardMotion=null;keepToolRowVisible(activeToolInput);}};
    }
    requestAnimationFrame(()=>keepToolRowVisible(inp));
}
const unitTabs=document.getElementById("unitTabs"),extraSave=document.getElementById("extraSave"),extraCopy=document.getElementById("extraCopy");
let unitKind="length",unitSource="km",unitRaw="1";
const unitSessions=new Map();

extraDialog.addEventListener("cancel",e=>{
    if(releaseNativeEditor(extraDialog)){e.preventDefault();queueViewportSync();}
    else if(!toolKeyboard.hidden){e.preventDefault();closeToolKeyboard();}
    else{e.preventDefault();closeToolSheet();}
});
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
let lifeActiveId=null;
const LIFE_PROFILES_KEY="calclab-life-profiles",LIFE_SELECTED_KEY="calclab-life-selected";
function lifeProfiles(){
    try{
        const raw=settings.getItem(LIFE_PROFILES_KEY);
        if(raw!==null){const a=JSON.parse(raw);return Array.isArray(a)?a.filter(p=>p&&typeof p.id==="string"&&Array.isArray(p.values)):[];}
        const legacy=JSON.parse(settings.getItem("calclab-life-profile")||"null");
        if(legacy&&Array.isArray(legacy.values)){
            const [birth,target]=legacy.values;lifeData(birth,Number(target));
            const a=[{id:"legacy-life",values:[birth,Number(target),"我的人生旅程"]}];
            settings.setItem(LIFE_PROFILES_KEY,JSON.stringify(a));settings.setItem(LIFE_SELECTED_KEY,a[0].id);return a;
        }
    }catch{}
    return [];
}
function saveLifeProfile(values){
    const [birth,target,rawName]=values,name=String(rawName||"").trim();
    lifeData(birth,target);if(!name)throw Error("请先填写名称");
    const all=lifeProfiles(),idx=all.findIndex(p=>p.id===lifeActiveId),record={id:idx>=0?lifeActiveId:Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,9),values:[birth,target,name]};
    if(idx>=0)all[idx]=record;else all.push(record);
    settings.setItem(LIFE_PROFILES_KEY,JSON.stringify(all));
    if(!lifeProfiles().some(p=>p.id===record.id&&JSON.stringify(p.values)===JSON.stringify(record.values)))throw Error("本地保存失败");
    lifeActiveId=record.id;settings.setItem(LIFE_SELECTED_KEY,record.id);return record;
}
function deleteLifeProfile(id){
    const all=lifeProfiles().filter(p=>p.id!==id);settings.setItem(LIFE_PROFILES_KEY,JSON.stringify(all));
    if(lifeProfiles().some(p=>p.id===id))throw Error("本地删除失败");
    if(settings.getItem(LIFE_SELECTED_KEY)===id)settings.setItem(LIFE_SELECTED_KEY,all[0]?.id||"");
    if(lifeActiveId===id){lifeActiveId=null;const next=all[0];openExtra("life",next?.values||["",80,""],next?.id||null);}
    else{const result=calcExtra();}
}
function openExtra(key,values,profileId=null){
    if(key==="formulaLibrary"){openFormulaList();return;}
    if(!extraConfig[key])return;
    resetLibraryLayout();resetBatchSession();if(key==="batch"&&profileId)batchPendingTemplate=profileId;rememberTool(key);
    if(key==="life"){
        const all=lifeProfiles();
        if(!values){const saved=all.find(p=>p.id===settings.getItem(LIFE_SELECTED_KEY))||all[0];values=saved?.values||["",80,""];profileId=saved?.id||null;}
        lifeActiveId=profileId;
        if(profileId)settings.setItem(LIFE_SELECTED_KEY,profileId);
    }
    if(key==="countdown")countdownActiveId=profileId;resetFx(key==="exchange"?values:null);
    if(key==="workdays"&&values?.length===2)values=[...values,"weekdays"];
    const cfg=extraConfig[key];if(!cfg)return;releaseNativeEditor(extraDialog);activeExtra=key;closeToolKeyboard();document.getElementById("toolSupplement").hidden=true;document.getElementById("toolSupplement").replaceChildren();
    extraDialog.classList.toggle("unit-sheet",key==="unit");unitTabs.hidden=key!=="unit";
    document.getElementById("extraTitle").textContent=cfg.title;document.getElementById("extraTitle").title=cfg.title;document.getElementById("extraHint").textContent=cfg.hint;extraFields.replaceChildren();extraStatus.textContent="";
    if(key==="unit"){
        unitSessions.clear();
        unitKind=units[values?.[0]]?values[0]:"length";unitSource=units[unitKind].some(x=>x[0]===values?.[2])?values[2]:units[unitKind][0][0];unitRaw=String(values?.[1]??1);
        if(!extraDialog.open){extraDialog.showModal();focusPanel(extraDialog);}renderUnitTabs();renderUnitRows(false);extraDialog.querySelector(".sheet-body").scrollTop=0;return;
    }
    cfg.fields.forEach((field,i)=>{
        const row=document.createElement("div");row.className="sheet-row";const label=document.createElement("span");label.className="sheet-label";label.textContent=field.label;row.append(label);
        const control=document.createElement("span");control.className="sheet-control";
        const inp=document.createElement(field.type==="number"?"button":field.type==="select"?"select":field.type==="textarea"?"textarea":"input");inp.dataset.field=String(i);inp.setAttribute("aria-label",field.label);
        if(field.type==="select"){for(const [value,name] of (typeof field.options==="function"?field.options():field.options))inp.add(new Option(name,value));}
        else if(field.type==="textarea"){row.classList.add("sheet-cashflow-row");inp.className="sheet-cashflow";inp.rows=5;inp.maxLength=field.maxLength||16000;inp.placeholder=field.placeholder||"";inp.spellcheck=false;inp.addEventListener("focus",closeToolKeyboard);}
        else if(field.type==="number"){inp.type="button";inp.className="sheet-number";inp.addEventListener("click",()=>focusToolInput(inp));}else{inp.type=["date","time","hidden"].includes(field.type)?field.type:"text";if(field.type==="hidden")row.hidden=true;if(field.maxLength)inp.maxLength=field.maxLength;inp.addEventListener("focus",closeToolKeyboard);if(inp.type==="text"){inp.enterKeyHint="done";inp.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.isComposing&&e.keyCode!==229){e.preventDefault();releaseNativeEditor(extraDialog);queueViewportSync();}});}}
        inp.value=values?.[i]??(typeof field.value==="function"?field.value():field.value);
        if(field.type==="number")renderToolNumber(inp);
        // input and change can both report the same value; a blur must not destroy
        // the save/list button under the pointer before its click is delivered.
        let lastInputValue=inp.value;inp.dataset.lastValue=inp.value;
        const onFieldChange=()=>{
            if(inp.value===(key==="batch"?inp.dataset.lastValue:lastInputValue))return;
            lastInputValue=inp.value;inp.dataset.lastValue=inp.value;
            if(key==="exchange"&&i<2){resetFx();const r=fxInputs()[3];r.value="";renderToolNumber(r);}if(key==="position")updatePositionFields();if(key==="sample")updateSampleFields();
            if(key==="metric")updateMetricFields();if(key==="countdown")updateCountdownFields();if(key==="lunar")updateLunarFields();if(key==="prepayment")updatePrepaymentFields();calcExtra();
        };
        inp.addEventListener("input",onFieldChange);
        inp.addEventListener("change",onFieldChange);
        if(field.type==="select")inp.addEventListener("focus",closeToolKeyboard);
        control.append(inp);
        if(key==="batch"&&i===0){const bar=uiEl("div","batch-input-actions");const fill=raw=>{inp.value=raw;inp.dispatchEvent(new Event("input",{bubbles:true}));};bar.append(uiButton("填入示例","detail-action",()=>fill(field.example)),uiButton("清空表格","detail-action",()=>fill("")));control.append(bar);const templates=uiEl("div","batch-input-actions");templates.append(uiButton("使用模板","detail-action",()=>openBatchTemplateManager(fxInputs().map(x=>x.value))),uiButton("保存为模板","detail-action",saveCurrentBatchTemplate));control.append(templates,uiEl("p","batch-template-notice"));}
        const unit=document.createElement("span");unit.className="sheet-unit";unit.textContent=field.unit||"";control.append(unit);row.append(control);extraFields.append(row);
        if(field.type==="number")row.addEventListener("click",e=>{if(!inp.contains(e.target))focusToolInput(inp);});
    });
    if(key==="life"){const nameRow=extraFields.querySelector('[data-field="2"]')?.closest(".sheet-row");if(nameRow)extraFields.prepend(nameRow);}
    if(key==="metric")updateMetricFields();if(key==="position")updatePositionFields();if(key==="sample")updateSampleFields();
    if(key==="countdown")updateCountdownFields();if(key==="lunar")updateLunarFields();if(key==="prepayment")updatePrepaymentFields();
    if(!extraDialog.open){extraDialog.showModal();focusPanel(extraDialog);}
    extraDialog.querySelector(".sheet-body").scrollTop=0;calcExtra();
}
function calcExtra(){
    if(activeExtra==="formulaLibrary")return formulaView==="run"?calculateLibraryFormula():null;
    if(activeExtra==="toolManager")return null;
    if(activeExtra==="unit")return calcUnitSheet();
    if(activeExtra==="batch")updateBatchFields();
    const cfg=extraConfig[activeExtra],inputs=[...extraFields.querySelectorAll("[data-field]")].sort((a,b)=>Number(a.dataset.field)-Number(b.dataset.field));extraResult.replaceChildren();extraStatus.textContent="";
    try{
        if(inputs.some((x,i)=>!x.closest(".sheet-row").hidden&&cfg.fields[i].type!=="select"&&!cfg.fields[i].optional&&!x.value.trim()))throw Error("输入数值后实时显示结果");
        const values=inputs.map((x,i)=>cfg.fields[i].type==="number"&&!cfg.fields[i].raw?Number(x.value):x.value);
        if(values.some(x=>typeof x==="number"&&!Number.isFinite(x)))throw Error("数值无效");
        if(activeExtra==="exchange"&&fxQuote){if(fxQuote.base===values[0]&&fxQuote.quote===values[1]&&fxQuote.rate===values[3])values.push(fxQuote.date,fxQuote.source);else fxQuote=null;}
        const rows=cfg.calc(values);rows.forEach(([k,v])=>{const row=document.createElement("div");row.className="sheet-row result-row";const label=document.createElement("span"),val=document.createElement("strong");label.textContent=k;val.textContent=v;row.append(label,val);extraResult.append(row);});renderToolSupplement(values);return {values,rows};
    }catch(e){const row=document.createElement("div");row.className="sheet-placeholder";row.textContent=e.message;extraResult.append(row);renderToolSupplement(null);return null;}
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
    inp.value=v;if(activeExtra==="exchange"&&inp.dataset.field==="3"){fxQuote=null;fxRequest++;fxBusy=false;fxNotice="";}renderToolNumber(inp);calcExtra();
}
toolKeyboard.querySelectorAll("[data-tool-key]").forEach(b=>b.addEventListener("click",()=>toolKey(b.dataset.toolKey)));
extraDialog.addEventListener("keydown",e=>{if(!activeToolInput||e.ctrlKey||e.metaKey||e.altKey)return;const key=e.key==="Backspace"?"←":e.key==="Enter"?"完成":e.key==="-"?"+/-":e.key==="Delete"?"C":e.key;if(/^[0-9.]$/.test(key)||["←","完成","+/-","C"].includes(key)){e.preventDefault();toolKey(key);}});
extraDialog.addEventListener("focusin",e=>{if(isNativeEditor(e.target))extraDialog.classList.add("native-editor-used");});
extraDialog.addEventListener("focusout",e=>{if(isNativeEditor(e.target))queueViewportSync();});
extraDialog.addEventListener("close",()=>{if(extraDialog.open)return;resetBatchSession();extraDialog.classList.remove("native-editor-used");releaseNativeEditor(extraDialog);closeToolKeyboard();resetSheetOffset(extraDialog);if(sheetRestore){sheetRestore.cancel();sheetRestore=null;}sheetDrag=null;queueViewportSync();});
/* Direct manipulation: no easing while the finger is moving. */
const sheetHandle=extraDialog.querySelector(".sheet-handle"),sheetHead=extraDialog.querySelector(".sheet-head");
let sheetDrag=null,suppressHandleClick=false,sheetRestore=null;
function rubberDistance(d,limit=110){return Math.sign(d)*limit*(1-1/(1+Math.abs(d)*.42/limit));}
function beginSheetDrag(e){
    if(e.currentTarget===sheetHead&&e.target.closest("button"))return;
    if(e.button!==0&&e.pointerType==="mouse")return;
    if(sheetRestore){sheetRestore.cancel();sheetRestore=null;}
    sheetDrag={id:e.pointerId,y:e.clientY,t:performance.now(),lastY:e.clientY,lastT:performance.now(),velocity:0,offset:0};suppressHandleClick=false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
}
function moveSheetDrag(e){
    if(sheetDrag?.id!==e.pointerId)return;
    const now=performance.now(),dy=e.clientY-sheetDrag.y,dt=Math.max(1,now-sheetDrag.lastT);
    sheetDrag.velocity=.35*sheetDrag.velocity+.65*(e.clientY-sheetDrag.lastY)/dt;sheetDrag.lastY=e.clientY;sheetDrag.lastT=now;
    sheetDrag.offset=dy>=0?Math.min(dy,extraDialog.offsetHeight):rubberDistance(dy,60);
    if(Math.abs(dy)>3)setSheetOffset(extraDialog,sheetDrag.offset);
}
function finishSheetDrag(e){
    if(sheetDrag?.id!==e.pointerId)return;
    const {offset,velocity,lastT}=sheetDrag;sheetDrag=null;
    const v=performance.now()-lastT>90?0:velocity;
    if(e.type==="pointerup"&&(offset>90||offset>25&&v>.55)){
        suppressHandleClick=true;
        closeToolSheet();resetSheetOffset(extraDialog);
    }else{
        resetSheetOffset(extraDialog);
        if(Math.abs(offset)>3){suppressHandleClick=true;sheetRestore=animateGesture(extraDialog,{y:offset,sx:sheetScale(offset)},{y:0,sx:1},{duration:280});}
    }
}
for(const target of [sheetHandle,sheetHead]){
    target.addEventListener("pointerdown",beginSheetDrag);target.addEventListener("pointermove",moveSheetDrag);
    target.addEventListener("pointerup",finishSheetDrag);target.addEventListener("pointercancel",finishSheetDrag);
}
sheetHandle.addEventListener("click",()=>{if(!suppressHandleClick)closeToolSheet();suppressHandleClick=false;});
extraDialog.querySelector(".sheet-body").addEventListener("click",e=>{if(!e.target.closest("#extraFields,.batch-controls")){releaseNativeEditor(extraDialog);if(activeToolInput)closeToolKeyboard();}});

extraSave.onclick=async()=>{releaseNativeEditor(extraDialog);if(activeExtra==="formulaLibrary"){await saveFormulaCalculation();return;}const r=calcExtra();if(!r)return;try{if(activeExtra==="batch"&&r.values[3]==="formula"&&batchModel(r.values).pending)throw Error("请先完成公式和列映射");if(activeExtra==="countdown"){persistCountdown(r);return;}if(activeExtra==="life"){persistLifeResult(r);return;}const entry={type:"extra",expression:extraConfig[activeExtra].title+"："+(activeExtra==="batch"?batchModel(r.values).table.rows.length+" 行 · "+(r.values[3]==="formula"?batchModel(r.values).template.name:batchOperations.find(x=>x[0]===r.values[3])[1]):activeExtra==="irr"?parseCashFlows(r.values[1]).length+" 笔现金流 · "+irrPeriods[r.values[0]][1]+"度":(extraConfig[activeExtra].fields.some(f=>f.type==="textarea")?"已保存输入数据 · "+r.values.filter(x=>typeof x==="string").map(x=>x.split(/\r?\n/).length).reduce((a,b)=>Math.max(a,b),1)+" 行":r.values.join(" / "))),result:r.rows[0][1],createdAt:Date.now(),metadata:{key:activeExtra,values:r.values}};if(entry.metadata.key==="batch"){if(r.values[3]!=="formula")entry.metadata.values=r.values.slice(0,6);await guardBatchBackup(entry);}await addHistory(entry);extraStatus.textContent="已保存";}catch(e){extraStatus.textContent=["life","batch"].includes(activeExtra)?e.message:"历史保存失败";}};
extraCopy.onclick=async()=>{releaseNativeEditor(extraDialog);const r=calcExtra();if(!r)return;try{if(activeExtra==="batch"&&r.values[3]==="formula"&&batchModel(r.values).pending){extraStatus.textContent="请先完成公式和列映射";return;}if(activeExtra==="batch"&&batchView&&!batchView.rows.length){extraStatus.textContent="没有匹配行可复制";return;}await navigator.clipboard.writeText(activeExtra==="batch"?analysisTSV(batchModel(r.values).headers,batchView?.rows||batchModel(r.values).detail):r.rows.map(x=>x.join("：")).join("\n"));extraStatus.textContent=activeExtra==="batch"&&batchView?.rows.length!==batchModel(r.values).detail.length?"已复制筛选结果":"已复制";}catch{extraStatus.textContent="当前环境无法复制";}};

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
function positionFunctionMenu(){
    renderToolQuickAccess();
    const r=functionTrigger.getBoundingClientRect();
    const w=window.innerWidth,h=appFrame.getBoundingClientRect().bottom;
    const safeTop=parseFloat(getComputedStyle(document.querySelector(".mobile-calculator")).paddingTop)||0;
    const edge=Math.min(h-8,r.bottom-2);
    const bottom=Math.max(8,window.innerHeight-edge);
    const available=Math.max(145,edge-safeTop-10);
    const targetHeight=Math.min(560,Math.round(h*.62),available);
    const scroll=functionMenu.querySelector(".function-scroll");
    scroll.scrollTop=0;
    functionMenu.style.setProperty("--menu-right",Math.max(8,w-r.right)+"px");
    functionMenu.style.setProperty("--menu-bottom",bottom+"px");
    functionMenu.style.setProperty("--menu-height",targetHeight+"px");
}
function showFunctionMenu(){positionFunctionMenu();openPopup(functionMenu,functionTrigger);}
bindPopup(functionMenu,functionTrigger,positionFunctionMenu);

document.querySelectorAll("[data-menu-extra]").forEach(b=>b.addEventListener("click",()=>launchTool(b.dataset.menuExtra)));
/* V0.18.1: check/repair the offline release without clearing data or forcing a reload. */
const updateButton=document.getElementById("checkUpdateBtn"),offlineStatusEl=document.getElementById("offlineStatus"),updateFeedback=document.getElementById("updateFeedback");
let offlineRegistrationPromise=null,updateBusy=false,offlineStatusId=0;
const offlineSupported=()=>("serviceWorker" in navigator)&&/^https?:$/.test(location.protocol)&&window.isSecureContext;
const appVersionCompare=(a,b)=>{const x=String(a).split(".").map(Number),y=String(b).split(".").map(Number);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2];};
function timed(work,ms=10000){let timer;return Promise.race([Promise.resolve(work),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),ms);})]).finally(()=>clearTimeout(timer));}
function registerOfflineWorker(){
    if(!offlineSupported())return Promise.reject(Error("此环境不支持离线服务"));
    if(!offlineRegistrationPromise){const p=navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"});offlineRegistrationPromise=p;p.then(()=>{if(offlineRegistrationPromise===p)offlineRegistrationPromise=null;},()=>{if(offlineRegistrationPromise===p)offlineRegistrationPromise=null;});}
    return offlineRegistrationPromise;
}
function requestWorkerStatus(worker,type="CALCLAB_STATUS",timeout=2500){
    if(!worker)return Promise.reject(Error("离线服务尚未激活"));
    return new Promise((resolve,reject)=>{
        const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();reject(Error("离线服务响应超时"));},timeout);
        const finish=(fn,value)=>{clearTimeout(timer);channel.port1.close();fn(value);};
        channel.port1.onmessage=e=>{
            const s=e.data;if(!s||typeof s.ready!=="boolean"||!/^\d+\.\d+\.\d+$/.test(s.version||""))return finish(reject,Error("离线服务响应无效"));
            finish(resolve,s);
        };
        try{worker.postMessage({type},[channel.port2]);}catch(e){finish(reject,e);}
    });
}
function showOfflineStatus(s){
    if(!s){offlineStatusEl.textContent=offlineSupported()?"缓存状态待确认":"此环境不支持离线服务";return;}
    offlineStatusEl.textContent=s.ready?(appVersionCompare(s.version,APP_VERSION)>0?"新版本 V"+s.version+" 已就绪":"已就绪 · V"+s.version):s.availableVersion?"当前缓存不完整 · 备用 V"+s.availableVersion:"缓存不完整 · 联网可修复";
}
async function refreshOfflineStatus(){
    const id=++offlineStatusId;
    if(!offlineSupported()){showOfflineStatus(null);return;}
    try{const reg=await timed(navigator.serviceWorker.getRegistration(),3000),s=await requestWorkerStatus(reg?.active||navigator.serviceWorker.controller);if(id===offlineStatusId)showOfflineStatus(s);}catch{if(id===offlineStatusId)showOfflineStatus(null);}
}
async function remoteReleaseVersion(){
    const c=new AbortController(),timer=setTimeout(()=>c.abort(),7000);
    try{const response=await fetch("./release.json",{cache:"no-store",signal:c.signal});if(!response.ok)throw Error("版本信息不可用");const data=await response.json();if(!/^\d+\.\d+\.\d+$/.test(data?.version||""))throw Error("版本信息无效");return data.version;}finally{clearTimeout(timer);}
}
async function waitOfflineActivation(reg){
    const worker=reg.installing||reg.waiting;if(!worker)return;
    await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>finish(reject,Error("新版本准备超时")),16000);
        const finish=(fn,value)=>{clearTimeout(timer);worker.removeEventListener("statechange",changed);fn(value);};
        function changed(){if(worker.state==="activated")finish(resolve);else if(worker.state==="redundant")finish(reject,Error("新版本完整性校验未通过"));}
        worker.addEventListener("statechange",changed);changed();
    });
}
function setUpdateFeedback(message){updateFeedback.textContent=message;updateFeedback.hidden=!message;}
function saveUpdateDraft(){
    const state=captureEdit(),raw=JSON.stringify({at:Date.now(),state});
    if(raw.length>200000||state.tokens.length>2000||!validUpdateDraft(raw))throw Error("算式无法安全暂存");
    sessionStorage.setItem(UPDATE_DRAFT_KEY,raw);if(sessionStorage.getItem(UPDATE_DRAFT_KEY)!==raw)throw Error("算式暂存失败");
}
function validUpdateDraft(raw){
    if(typeof raw!=="string"||raw.length>200000)return null;
    try{
        const d=JSON.parse(raw),s=d.state;if(!Number.isFinite(d.at)||Math.abs(Date.now()-d.at)>3600000||!s||!Array.isArray(s.tokens)||s.tokens.length>2000||!Number.isInteger(s.index)||s.index< -1||s.index>=s.tokens.length||(!s.tokens.length&&s.index!==-1)||typeof s.committed!=="boolean"||typeof s.closingEdit!=="boolean"||typeof s.replaceSelectedOnNumber!=="boolean"||typeof s.answer!=="string"||(s.answer!==""&&!Number.isFinite(Number(s.answer))))return null;
        const tokens=s.tokens.map(t=>{if(!t||!["number","operator","paren","percent","rootop"].includes(t.type)||typeof t.display!=="string"||typeof t.eval!=="string"||t.display.length>20000||t.eval.length>20000||t.atomic!==undefined&&typeof t.atomic!=="boolean"||t.scientific!==undefined&&typeof t.scientific!=="boolean")throw Error("invalid token");return {type:t.type,display:t.display,eval:t.eval,atomic:t.atomic===true,...(t.scientific?{scientific:true}:{})};});
        return {tokens,index:s.index,committed:s.committed,closingEdit:s.closingEdit,replaceSelectedOnNumber:s.replaceSelectedOnNumber,answer:s.answer};
    }catch{return null;}
}
function restoreUpdateDraft(){
    try{const raw=sessionStorage.getItem(UPDATE_DRAFT_KEY);if(!raw)return;sessionStorage.removeItem(UPDATE_DRAFT_KEY);const s=validUpdateDraft(raw);if(s)applyEdit(s);}catch{}
}
function confirmPreparedUpdate(state){
    if(!state?.ready||appVersionCompare(state.version,APP_VERSION)<=0)return false;
    if(saving||safetyBusy||dataManagerBusy||reusableWriteBusy){setUpdateFeedback("正在保存数据，请稍后重试。");return true;}
    if(!confirm("V"+state.version+" 已准备完成。现在重启页面？主计算器的当前算式会暂存，撤销栈及其他工具未保存内容不会恢复。")){setUpdateFeedback("新版本已准备好，当前页面不变。");return true;}
    try{saveUpdateDraft();}catch{if(!confirm("无法暂存当前算式，仍要重启页面吗？")){setUpdateFeedback("已取消重启，当前算式保留。");return true;}}
    location.reload();return true;
}
async function checkAppUpdate(){
    if(updateBusy)return;updateBusy=true;updateButton.disabled=true;setUpdateFeedback("正在检查版本和离线缓存…");
    let state=null;
    try{
        if(!offlineSupported()){setUpdateFeedback("此环境不支持后台更新，请使用 Safari 或支持 PWA 的浏览器。");return;}
        if(saving||safetyBusy||dataManagerBusy||reusableWriteBusy){setUpdateFeedback("正在保存数据，请稍后重试。");return;}
        let reg=await timed(navigator.serviceWorker.getRegistration(),3000);if(!reg){if(navigator.onLine===false){setUpdateFeedback("当前离线，需首次联网准备缓存。");return;}reg=await timed(registerOfflineWorker(),8000);}
        try{state=await requestWorkerStatus(reg.active||navigator.serviceWorker.controller);showOfflineStatus(state);}catch{}
        // An already prepared update can be applied even without a connection.
        if(confirmPreparedUpdate(state))return;
        if(navigator.onLine===false){setUpdateFeedback(state?.ready?"当前离线，现有版本可正常使用。":"当前离线，缓存需联网修复。");return;}
        const published=await remoteReleaseVersion();
        await timed(reg.update(),10000);await waitOfflineActivation(reg);
        reg=await navigator.serviceWorker.getRegistration()||reg;
        state=await requestWorkerStatus(reg.active||navigator.serviceWorker.controller);
        if(!state.ready&&state.version===published){setUpdateFeedback("缓存不完整，正在修复…");state=await requestWorkerStatus(reg.active||navigator.serviceWorker.controller,"CALCLAB_REPAIR",18000);}
        showOfflineStatus(state);
        if(confirmPreparedUpdate(state))return;
        if(state.ready&&state.version===published&&state.version===APP_VERSION)setUpdateFeedback("已是最新版本，离线缓存完整。");
        else if(!state.ready)setUpdateFeedback("离线缓存尚未完整，请联网后重试；本地数据未改变。");
        else setUpdateFeedback("新版本尚未准备完成，请稍后重试。当前版本继续可用。");
    }catch{setUpdateFeedback(navigator.onLine===false?"当前离线，未执行重启。":"暂未完成更新检查或缓存修复，当前页面和数据保留，请稍后重试。");}
    finally{updateBusy=false;updateButton.disabled=false;refreshOfflineStatus();}
}
updateButton.addEventListener("click",checkAppUpdate);
if(offlineSupported()){
    navigator.serviceWorker.addEventListener("controllerchange",()=>{if(document.getElementById("settingsMenu").open)refreshOfflineStatus();});
    for(const type of ["online","offline"])window.addEventListener(type,()=>{if(document.getElementById("settingsMenu").open)refreshOfflineStatus();});
}

document.getElementById("layoutInfoBtn").addEventListener("click",async()=>{
    const m=viewportMeasurements(),frame=appFrame.getBoundingClientRect(),key=document.querySelector(".keypad").getBoundingClientRect();
    const info="V"+APP_VERSION+" | "+(m.standalone?"PWA":"浏览器")+" | screen "+m.screenWidth+"×"+m.screenHeight+" | viewport "+m.width+"×"+m.inner+" | visible "+Math.round(m.visual)+" | client "+m.client+" | frame "+Math.round(frame.bottom)+" | keypad "+Math.round(key.bottom)+" | gap "+Math.round(frame.bottom-key.bottom)+" | screen差 "+Math.round(m.screenHeight-frame.bottom);
    document.getElementById("layoutInfoText").textContent=info;
    try{await navigator.clipboard.writeText(info);}catch{}
});

const settingsMenu=document.getElementById("settingsMenu"),settingsTrigger=document.getElementById("openSettingsBtn");
settingsTrigger.addEventListener("click",()=>{
    if(settingsMenu.open){settingsMenu.close();return;}
    const r=functionMenu.getBoundingClientRect();
    settingsMenu.style.setProperty("--settings-top",Math.max(12,r.top)+"px");
    settingsMenu.style.setProperty("--menu-right",Math.max(8,innerWidth-r.right)+"px");
    closePopup(functionMenu);settingsMenu.showModal();focusPanel(settingsMenu);settingsTrigger.setAttribute("aria-expanded","true");refreshOfflineStatus();
});
settingsMenu.addEventListener("close",()=>settingsTrigger.setAttribute("aria-expanded",String(settingsMenu.open)));
document.getElementById("closeSettingsBtn").addEventListener("click",()=>settingsMenu.close());

/* Native scrolling: no non-passive touchmove on ordinary scroll areas. */
const functionScroll=functionMenu.querySelector(".function-scroll");
/* A horizontal gesture changes converter categories; native vertical scrolling stays intact. */
const unitSwipeArea=extraDialog.querySelector(".sheet-body");
let unitSwipe=null,unitSwipeBlockUntil=0;
unitSwipeArea.addEventListener("touchstart",e=>{
    if(activeExtra!=="unit"||e.touches.length!==1){unitSwipe=null;return;}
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
extraDialog.addEventListener("close",()=>{if(extraDialog.open)return;unitSwipe=null;extraFields.style.transform="";unitSwipeBlockUntil=0;});

/* Local countdown dashboard and progress card. */
const toolSupplement=document.getElementById("toolSupplement");
function persistLifeResult(r){const saved=saveLifeProfile(r.values);extraFields.querySelector('[data-field="2"]').value=saved.values[2];renderToolSupplement(saved.values);extraStatus.textContent="人生档案已保存";}
function countdownIcon(kind){
    const paths={lunarBirthday:'<path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5ZM17 3v6m-3-3h6"/>',weekend:'<rect x="4" y="6" width="16" height="15" rx="3"/><path d="M8 3v6m8-6v6M4 11h16"/>',offwork:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l-4 3"/>',holiday:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M7 14h2m3 0h2m3 0h1M7 17h2m3 0h2"/>',birthday:'<path d="M4 13h16v8H4zM4 17h16M8 13V9m4 4V8m4 5V9M8 6v1m4-3v2m4 0v1"/>',anniversary:'<path d="M12 20 4.5 12.5a5 5 0 0 1 7.5-6.6 5 5 0 0 1 7.5 6.6Z"/>',custom:'<circle cx="12" cy="14" r="8"/><path d="M9 2h6m-3 0v4m5 1 2-2m-7 4v5l3 2"/>'};
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[kind]||paths.custom)+'</svg>';
}

function updateCountdownFields(){
    const inputs=extraFields.querySelectorAll("[data-field]");if(inputs.length<9)return;
    const kind=inputs[0].value;
    inputs[2].closest(".sheet-row").hidden=!["birthday","anniversary","custom"].includes(kind);
    inputs[3].closest(".sheet-row").hidden=!["offwork","custom"].includes(kind);
    inputs[4].closest(".sheet-row").hidden=kind!=="holiday";
    inputs[5].closest(".sheet-row").hidden=kind!=="custom";
    for(let i=6;i<9;i++)inputs[i].closest(".sheet-row").hidden=kind!=="lunarBirthday";
}
function updateLunarFields(){
    const inputs=extraFields.querySelectorAll("[data-field]");if(inputs.length!==6)return;
    const lunar=inputs[0].value==="lunar";inputs[1].closest(".sheet-row").hidden=lunar;
    for(let i=2;i<6;i++)inputs[i].closest(".sheet-row").hidden=!lunar;
}
function updatePrepaymentFields(){
    const inputs=extraFields.querySelectorAll("[data-field]");if(inputs.length===8)inputs[5].closest(".sheet-row").hidden=inputs[6].value==="full";
}
const schedulePageSize=12,lifeGridLabels={year:"年",month:"月",week:"周"};
let lifeGridMode="year",lifeMilestonesExpanded=false;
function scheduleCsv(rows){
    return "\uFEFF"+["期数,本期还款（元）,本金（元）,利息（元）,剩余本金（元）",...rows.map(x=>[x.period,...[x.payment,x.principal,x.interest,x.balance].map(v=>v.toFixed(2))].join(","))].join("\r\n");
}
function renderLoanSchedule(values){
    toolSupplement.replaceChildren();if(!values)return;
    const prepay=activeExtra==="prepayment",rows=prepay?prepaymentData(...values).rows:loanSchedule(...values);
    const section=uiEl("section","loan-detail"),header=uiEl("div","detail-head"),name=uiEl("strong","",prepay?"调整后还款明细":"还款明细");
    const exportButton=uiButton("导出 CSV","detail-action schedule-export",()=>{downloadLocalFile("CalcLab-"+(prepay?"提前还贷":"还款明细")+"-"+todayISO()+".csv",scheduleCsv(rows),"text/csv;charset=utf-8");extraStatus.textContent="已发起导出（"+rows.length+" 期）";});
    exportButton.disabled=!rows.length;header.append(name,exportButton);section.append(header);
    const note=uiEl("div","detail-note",prepay?"以下仅为提前还款后的正常还款，不含本次一次性本金和手续费。":"按期末余额计算；各期金额显示两位小数，逐项舍入相加可能与总额存在分位差。");section.append(note);
    if(!rows.length){section.append(uiEl("div","sheet-placeholder","贷款已结清，无后续还款。"));toolSupplement.append(section);return;}
    const viewport=uiEl("div","schedule-viewport"),table=uiEl("table","schedule-table"),thead=uiEl("thead"),headerRow=uiEl("tr"),tbody=uiEl("tbody"),pager=uiEl("div","schedule-pager");
    viewport.setAttribute("role","region");viewport.setAttribute("aria-label","逐期还款明细，可横向滚动");viewport.tabIndex=0;
    for(const h of ["期数","本期还款","本金","利息","剩余本金"]){const th=uiEl("th","",h);th.scope="col";headerRow.append(th);}
    thead.append(headerRow);table.append(thead,tbody);viewport.append(table);section.append(viewport,pager);
    let page=0;const maxPage=Math.ceil(rows.length/schedulePageSize)-1,position=uiEl("span","schedule-position");
    const prev=uiButton("‹ 上一页","detail-action schedule-prev",()=>{if(page>0){page--;renderPage();}}),next=uiButton("下一页 ›","detail-action schedule-next",()=>{if(page<maxPage){page++;renderPage();}});
    function renderPage(){
        const batch=rows.slice(page*schedulePageSize,(page+1)*schedulePageSize),fmt=new Intl.NumberFormat("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:displayPrefs.grouping});tbody.replaceChildren();
        for(const x of batch){const tr=uiEl("tr");for(const [j,v] of [x.period,x.payment,x.principal,x.interest,x.balance].entries())tr.append(uiEl("td","",j===0?String(v):fmt.format(v)));tbody.append(tr);}
        position.textContent=batch[0].period+"–"+batch.at(-1).period+" 期 / "+rows.length+" 笔";prev.disabled=page===0;next.disabled=page===maxPage;
    }
    pager.append(prev,position,next);renderPage();toolSupplement.append(section);
}
function drawLifeGrid(canvas,data,mode){
    const W=640,pad=mode==="year"?22:55,right=16,cols=mode==="year"?10:mode==="month"?12:53,rowCount=mode==="year"?Math.ceil(data.rows.length/10):data.rows.length;
    const gap=mode==="year"?5:mode==="month"?4:2,step=(W-pad-right)/cols,cellW=step-gap,rowH=mode==="year"?step:mode==="month"?16:12,H=20+rowCount*rowH+Math.floor((rowCount-1)/(mode==="year"?10:10))*4;
    canvas.width=W*2;canvas.height=H*2;canvas.style.aspectRatio=W+" / "+H;
    const ctx=canvas.getContext("2d");if(!ctx)return;ctx.scale(2,2);ctx.clearRect(0,0,W,H);
    ctx.font="500 "+(mode==="year"?20:17)+"px -apple-system,BlinkMacSystemFont,sans-serif";ctx.textBaseline="middle";
    const colors={complete:"#ff9f0a",current:"#ffe2ad",future:"#3d3d43"};
    function tile(col,row,status,label){
        const x=pad+col*step,y=8+row*rowH+Math.floor(row/10)*4,cellH=rowH-gap;
        ctx.fillStyle=colors[status];ctx.fillRect(x,y,cellW,cellH);
        if(label!==undefined){ctx.fillStyle=status==="future"?"#b9b9c0":"#1c1c1e";ctx.textAlign="center";ctx.fillText(String(label),x+cellW/2,y+cellH/2);}
    }
    for(let age=0;age<data.rows.length;age++){
        if(mode==="year")tile(age%10,Math.floor(age/10),data.rows[age][0],age+1);
        else{
            if(age%5===0){ctx.fillStyle="#a5a5ac";ctx.textAlign="right";ctx.font="500 16px -apple-system,BlinkMacSystemFont,sans-serif";ctx.fillText(String(age),pad-6,8+age*rowH+Math.floor(age/10)*4+(rowH-gap)/2);}
            data.rows[age].forEach((status,col)=>tile(col,age,status));
        }
    }
}
function renderLifeVisuals(values){
    const [birth,expected]=values,now=todayISO(),grid=uiEl("section","life-grid-panel"),head=uiEl("div","detail-head"),tabs=uiEl("div","life-grid-tabs"),canvas=uiEl("canvas","life-grid-canvas"),summary=uiEl("div","life-grid-summary"),note=uiEl("div","detail-note");
    canvas.setAttribute("role","img");head.append(uiEl("strong","","人生方格"),tabs);tabs.setAttribute("role","group");tabs.setAttribute("aria-label","人生方格粒度");
    const legend=uiEl("div","life-grid-legend");
    for(const [status,label] of [["complete","已完整度过"],["current","当前"],["future","未到达参考节点"]]){const item=uiEl("span","life-grid-key");item.append(uiEl("i","life-grid-dot "+status),uiEl("span","",label));legend.append(item);}
    function renderGrid(){
        const data=lifeGridData(birth,expected,lifeGridMode,now),unit=lifeGridLabels[lifeGridMode];
        for(const b of tabs.children)b.setAttribute("aria-pressed",String(b.dataset.mode===lifeGridMode));
        summary.textContent="已度过 "+formatNumber(data.complete)+" / "+formatNumber(data.total)+" 个"+unit+"格";
        canvas.setAttribute("aria-label",summary.textContent+"，当前 "+data.current+" 格，未来 "+data.future+" 格");
        note.textContent=lifeGridMode==="year"?"每格为一个生日年，数字为该格结束时的周岁。":lifeGridMode==="month"?"每行是一个生日年，每格为一个公历月；行首数字为该年的起始周岁。":"每行是一个生日年，每格7天，年末不足一周单列一格；行首数字为起始周岁。";
        drawLifeGrid(canvas,data,lifeGridMode);
    }
    for(const [mode,label] of Object.entries(lifeGridLabels)){const b=uiButton(label,"life-grid-tab",()=>{lifeGridMode=mode;renderGrid();});b.dataset.mode=mode;tabs.append(b);}
    grid.append(head,summary,legend,canvas,note);renderGrid();
    const milestones=uiEl("section","milestone-panel"),mhead=uiEl("div","detail-head"),list=uiEl("div","milestone-list"),all=lifeMilestones(birth,now);
    const next=all.find(x=>x.delta>=0);mhead.append(uiEl("strong","","成长与时间里程碑"));
    const toggle=uiButton("展开全部","detail-action milestone-toggle",()=>{lifeMilestonesExpanded=!lifeMilestonesExpanded;renderMilestones();});mhead.append(toggle);milestones.append(mhead);
    if(next){const featured=uiEl("div","milestone-next"),left=uiEl("div","milestone-next-label");left.append(uiEl("small","",next.delta===0?"今天的里程碑":"下一个里程碑"),uiEl("strong","",next.name),uiEl("small","",next.date));featured.append(left,uiEl("strong","milestone-remaining",next.delta===0?"今天":formatNumber(next.delta)+" 天"));milestones.append(featured);}
    function renderMilestones(){
        toggle.textContent=lifeMilestonesExpanded?"收起":"展开全部";toggle.setAttribute("aria-expanded",String(lifeMilestonesExpanded));list.replaceChildren();
        const shown=lifeMilestonesExpanded?all:[...all.filter(x=>x.delta<0).slice(-2),...all.filter(x=>x.delta>=0).slice(0,4)];
        for(const x of shown){const row=uiEl("div","milestone-row"),left=uiEl("div","milestone-name");left.append(uiEl("strong","",x.name),uiEl("small","",x.date));row.append(left,uiEl("span",x.delta===0?"milestone-today":x.delta<0?"milestone-past":"milestone-future",x.delta===0?"今天":x.delta<0?"已过 "+formatNumber(-x.delta)+" 天":"还有 "+formatNumber(x.delta)+" 天"));list.append(row);}
    }
    renderMilestones();milestones.append(list,uiEl("div","detail-note","日期按出生后完整自然日或公历周年计算，仅用于记录时间，不是医学发育标准。"));toolSupplement.append(grid,milestones);
}
function renderToolSupplement(values){
    toolSupplement.hidden=!["countdown","life","loan","prepayment","exchange","grid",...proDetailKeys].includes(activeExtra);
    if(toolSupplement.hidden)return;
    if(activeExtra==="exchange"){renderFxSupplement();return;}
    if(proDetailKeys.includes(activeExtra)){renderProSupplement(activeExtra,values);return;}
    if(activeExtra==="grid"){toolSupplement.replaceChildren();if(values)renderAnalysisTable("网格交易明细",["买入价","卖出价","买入资金","净收益","收益率"],gridData(values).map(r=>[formatNumber(r.buy),formatNumber(r.sell),money(r.cost),money(r.net),pct(r.net/r.cost*100)]));return;}
    if(activeExtra==="loan"||activeExtra==="prepayment"){renderLoanSchedule(values);return;}
    if(activeExtra==="life"){
        toolSupplement.replaceChildren();
        const all=lifeProfiles(),selected=all.find(p=>p.id===lifeActiveId);
        if(values){
            const r=lifeData(...values.slice(0,2)),p=document.createElement("div");p.className="life-progress";
            function progressRow(label,detail,ratio){
                const head=document.createElement("div");head.className="life-progress-label";const a=document.createElement("span"),b=document.createElement("strong");a.textContent=label;b.textContent=detail;head.append(a,b);
                const bar=document.createElement("progress");bar.max=1;bar.value=Math.max(0,Math.min(1,ratio));p.append(head,bar);
            }
            progressRow("人生时间进度（参考）",pct(r.ratio*100),r.ratio);
            progressRow("距离参考目标",formatNumber(r.remaining)+" 天",r.ratio);
            progressRow("下次生日进度",formatNumber(r.birthdayDays)+" 天",r.birthdayRatio);
            const note=document.createElement("div");note.className="life-profile-note";note.textContent="参考年龄仅用于时间进度，不代表实际寿命。";p.append(note);
            const save=document.createElement("button");save.type="button";save.className="countdown-save life-save";
            save.textContent=selected&&JSON.stringify(selected.values)===JSON.stringify(values)?"已保存 · 自动更新":selected?"保存修改":"＋ 保存人生档案";
            save.onclick=()=>{const result=calcExtra();if(result){try{persistLifeResult(result);}catch(e){extraStatus.textContent=e.message;}}};toolSupplement.append(p,save);
        }
        const title=document.createElement("div");title.className="life-list-head";
        const label=document.createElement("span");label.textContent="已保存的人生档案";
        const add=document.createElement("button");add.type="button";add.className="life-add";add.textContent="＋ 新建";add.onclick=()=>openExtra("life",["",80,""]);title.append(label,add);toolSupplement.append(title);
        const list=document.createElement("div");list.className="sheet-group life-profiles";
        for(const item of all){
            const row=document.createElement("div");row.className="countdown-card life-card";row.classList.toggle("life-selected",item.id===lifeActiveId);
            const b=document.createElement("button");b.type="button";b.className="countdown-entry life-entry";b.dataset.lifeId=item.id;b.setAttribute("aria-pressed",String(item.id===lifeActiveId));
            const icon=document.createElement("span");icon.className="countdown-icon";icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg>';
            const body=document.createElement("span");body.className="countdown-text";const name=document.createElement("strong");name.className="countdown-name";name.textContent=item.values[2];const detail=document.createElement("span");detail.className="countdown-detail";
            try{const r=lifeData(...item.values.slice(0,2));detail.textContent=r.age+" 周岁 · 已历 "+formatNumber(r.elapsed)+" 天 · 生日 "+r.birthdayDays+" 天";}catch{detail.textContent="请更新档案";}
            body.append(name,detail);b.append(icon,body);b.onclick=()=>openExtra("life",item.values,item.id);
            const del=document.createElement("button");del.type="button";del.className="countdown-delete life-clear";del.setAttribute("aria-label","移除 "+item.values[2]);del.textContent="×";del.onclick=()=>{if(!window.confirm("移除「"+item.values[2]+"」的人生档案？"))return;try{deleteLifeProfile(item.id);}catch(e){extraStatus.textContent=e.message;}};row.append(b,del);list.append(row);
        }
        if(!all.length){const empty=document.createElement("div");empty.className="sheet-placeholder";empty.textContent="暂无档案，可保存自己或家人的人生旅程。";list.append(empty);}
        toolSupplement.append(list);if(values)renderLifeVisuals(values);return;
    }
    // Keep rows stable during the second-by-second refresh. Rebuild only for ordering or selection changes.
    const items=sortedCountdowns(),signature=JSON.stringify([countdownActiveId,countdownSortMode,items.map(x=>[x.id,!!x.pinned])]);
    if(!toolSupplement.querySelector(".countdown-saved")||toolSupplement.dataset.count!==signature){
        toolSupplement.replaceChildren();toolSupplement.dataset.count=signature;
        const save=document.createElement("button");save.type="button";save.className="countdown-save";save.onclick=()=>{const r=calcExtra();if(r)persistCountdown(r);};toolSupplement.append(save);
        const head=document.createElement("div");head.className="countdown-list-head";
        const title=document.createElement("span");title.textContent="已保存的倒计时";
        const sort=document.createElement("select");sort.className="countdown-sort";sort.setAttribute("aria-label","倒计时排序");for(const [value,label] of [["soonest","即将到期"],["newest","最近创建"],["name","名称排序"]])sort.add(new Option(label,value));sort.value=countdownSortMode;sort.onchange=()=>{countdownSortMode=sort.value;renderToolSupplement(values);};
        const add=document.createElement("button");add.type="button";add.className="life-add countdown-add";add.textContent="＋ 新建";add.onclick=()=>openExtra("countdown",["custom","",todayISO(),"18:00","nearest","once"]);head.append(title,sort,add);toolSupplement.append(head);
        const list=document.createElement("div");list.className="countdown-saved sheet-group";toolSupplement.append(list);
        for(const item of items){
            const row=document.createElement("div");row.className="countdown-card";row.classList.toggle("life-selected",item.id===countdownActiveId);
            const b=document.createElement("button");b.type="button";b.className="countdown-entry";b.dataset.countdownId=item.id;b.setAttribute("aria-pressed",String(item.id===countdownActiveId));b.onclick=()=>openExtra("countdown",item.values,item.id);
            const icon=document.createElement("span");icon.className="countdown-icon";icon.innerHTML=countdownIcon(item.values[0]);
            const text=document.createElement("span");text.className="countdown-text";const title=document.createElement("strong");title.className="countdown-name";const detail=document.createElement("span");detail.className="countdown-detail";text.append(title,detail);
            const chevron=document.createElement("span");chevron.className="countdown-chevron";chevron.setAttribute("aria-hidden","true");chevron.textContent="›";b.append(icon,text,chevron);
            const del=document.createElement("button");del.type="button";del.className="countdown-delete";del.setAttribute("aria-label","删除倒计时");del.textContent="×";del.onclick=()=>{settings.setItem("calclab-countdowns",JSON.stringify(savedCountdowns().filter(x=>x.id!==item.id)));if(countdownActiveId===item.id)countdownActiveId=null;renderToolSupplement(values);};
            const pin=document.createElement("button");pin.type="button";pin.className="countdown-pin";pin.setAttribute("aria-label",item.pinned?"取消置顶":"置顶倒计时");pin.setAttribute("aria-pressed",String(!!item.pinned));pin.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 5 5-3 1-4 4v3l-2 2-6-6 2-2h3l4-4zM9 15l-6 6"/></svg>';pin.onclick=()=>{const all=savedCountdowns(),x=all.find(x=>x.id===item.id);if(x){x.pinned=!x.pinned;settings.setItem("calclab-countdowns",JSON.stringify(all));renderToolSupplement(values);}};
            row.append(b,pin,del);list.append(row);
        }
        if(!list.children.length){const empty=document.createElement("div");empty.className="sheet-placeholder";empty.textContent="还没有保存的倒计时";list.append(empty);}
    }
    const save=toolSupplement.querySelector(".countdown-save");save.textContent=countdownActiveId?"保存修改":"＋ 保存此倒计时";save.disabled=!values;
    const entries=new Map([...toolSupplement.querySelectorAll("[data-countdown-id]")].map(x=>[x.dataset.countdownId,x]));
    for(const item of items){
        const b=entries.get(item.id);if(!b)continue;
        try{const r=countdownRows(item.values),kind=item.values[0],repeat=kind==="custom"?repeatNames[item.values[5]||"once"]:["birthday","lunarBirthday","anniversary"].includes(kind)?"每年":"";b.querySelector(".countdown-name").textContent=r[0][1];b.querySelector(".countdown-detail").textContent=(repeat&&repeat!=="不重复"?repeat+" · ":"")+r[3][0]+" "+r[3][1];}catch{b.querySelector(".countdown-name").textContent=item.values[1]||"节假日";b.querySelector(".countdown-detail").textContent="需要更新事件日期";}
    }
}
setInterval(()=>{
    if(!extraDialog.open||activeExtra!=="countdown"||document.hidden)return;
    const inputs=[...extraFields.querySelectorAll("[data-field]")];if(inputs.length!==9)return;
    try{const values=inputs.map(x=>x.value),rows=countdownRows(values),nodes=extraResult.querySelectorAll(".result-row strong");rows.forEach((r,i)=>{if(nodes[i]){nodes[i].textContent=r[1];nodes[i].previousElementSibling.textContent=r[0];}});renderToolSupplement(values);}catch{}
},1000);

/* Display preferences persist independently of calculation history. */
const decimalSetting=document.getElementById("decimalSetting"),historySizeSetting=document.getElementById("historySizeSetting"),groupingSetting=document.getElementById("groupingSetting");
function applyDisplayPrefs(refresh=false){
    decimalSetting.value=displayPrefs.decimals;historySizeSetting.value=displayPrefs.historySize;groupingSetting.checked=displayPrefs.grouping;
    document.getElementById("decimalValue").textContent=displayPrefs.decimals+" 位";document.getElementById("historySizeValue").textContent=displayPrefs.historySize+"%";
    document.documentElement.style.setProperty("--history-scale",displayPrefs.historySize/100);
    if(refresh){renderExpression();updateLiveResult();refreshHistory().catch(()=>{});}
}
decimalSetting.addEventListener("input",()=>{displayPrefs.decimals=+decimalSetting.value;settings.setItem("calclab-decimals",String(displayPrefs.decimals));applyDisplayPrefs(true);});
historySizeSetting.addEventListener("input",()=>{displayPrefs.historySize=+historySizeSetting.value;settings.setItem("calclab-history-size",String(displayPrefs.historySize));applyDisplayPrefs();});
groupingSetting.addEventListener("change",()=>{displayPrefs.grouping=groupingSetting.checked;settings.setItem("calclab-grouping",String(displayPrefs.grouping));applyDisplayPrefs(true);});
applyDisplayPrefs();

/* Long-press anywhere on the tool's content (except native controls/keyboard), then drag down.
   Ordinary taps and scrolling are unchanged; unit horizontal swipes keep their priority. */
let bodyHold=null,bodyBlockUntil=0;
const sheetBody=extraDialog.querySelector(".sheet-body");
function holdStart(e){
    if(!extraDialog.open||e.target.closest("input,select,textarea,.schedule-viewport,.detail-action,.life-grid-tab,.countdown-delete,.countdown-pin,.countdown-add,.countdown-save,.library-action,.tool-pref-action,.library-icon,.formula-card"))return;
    const p=e.touches?.[0]||e;if(e.touches&&e.touches.length!==1)return;
    bodyHold={x:p.clientX,y:p.clientY,t:performance.now(),offset:0,dragging:false,cancel:false};
}
function holdMove(e){
    if(!bodyHold||bodyHold.cancel)return;const p=e.touches?.[0]||e,dx=p.clientX-bodyHold.x,dy=p.clientY-bodyHold.y;
    if(!bodyHold.dragging){
        if(Math.hypot(dx,dy)<7)return;
        if(performance.now()-bodyHold.t<260||dy<0||Math.abs(dx)>dy*.7||e.cancelable===false){bodyHold.cancel=true;return;}
        bodyHold.dragging=true;if(sheetRestore){sheetRestore.cancel();sheetRestore=null;}unitSwipe=null;
    }
    if(e.cancelable)e.preventDefault();e.stopImmediatePropagation();
    bodyHold.offset=Math.max(0,Math.min(dy,extraDialog.offsetHeight));setSheetOffset(extraDialog,bodyHold.offset);
}
function holdEnd(e){
    if(!bodyHold)return;const h=bodyHold;bodyHold=null;if(!h.dragging)return;
    e.stopImmediatePropagation();bodyBlockUntil=performance.now()+500;
    if(!e.type.includes("cancel")&&h.offset>90){closeToolSheet();resetSheetOffset(extraDialog);}
    else{resetSheetOffset(extraDialog);sheetRestore=animateGesture(extraDialog,{y:h.offset,sx:sheetScale(h.offset)},{y:0,sx:1},{duration:280});}
}
sheetBody.addEventListener("touchstart",holdStart,{capture:true,passive:true});
sheetBody.addEventListener("touchmove",holdMove,{capture:true,passive:false});
sheetBody.addEventListener("touchend",holdEnd,{capture:true,passive:true});
sheetBody.addEventListener("touchcancel",holdEnd,{capture:true,passive:true});
sheetBody.addEventListener("pointerdown",e=>{if(e.pointerType==="mouse")holdStart(e);},true);
window.addEventListener("pointermove",e=>{if(e.pointerType==="mouse"&&bodyHold)holdMove(e);},true);
window.addEventListener("pointerup",e=>{if(e.pointerType==="mouse")holdEnd(e);},true);
sheetBody.addEventListener("click",e=>{if(performance.now()<bodyBlockUntil){e.preventDefault();e.stopImmediatePropagation();}},true);
extraDialog.addEventListener("close",()=>{if(!extraDialog.open)bodyHold=null;});

let lifeRefreshDate=todayISO();
setInterval(()=>{if(extraDialog.open&&activeExtra==="life"&&!document.hidden&&todayISO()!==lifeRefreshDate){lifeRefreshDate=todayISO();calcExtra();}},1000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&extraDialog.open&&activeExtra==="life"){lifeRefreshDate=todayISO();calcExtra();}});

/* V0.13: local-first tool preferences and formula library. No network dependency. */
const TOOL_PREFS_KEY="calclab-tool-prefs",FORMULA_LIBRARY_KEY="calclab-formula-library";
function localWrite(key,data){const v=JSON.stringify(data);settings.setItem(key,v);if(settings.getItem(key)!==v)throw Error("本地保存失败，请检查存储空间");}
function uiEl(tag,cls,txt){const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;}
function uiButton(label,cls,fn,aria){const b=uiEl("button",cls,label);b.type="button";if(aria)b.setAttribute("aria-label",aria);b.onclick=fn;return b;}
function toolCatalog(){return [...functionMenu.querySelectorAll("[data-menu-extra]")].map(b=>({key:b.dataset.menuExtra,label:b.textContent.trim(),icon:b.querySelector("svg")}));}
function readToolPrefs(){
    const valid=new Set(toolCatalog().map(t=>t.key));
    try{const p=JSON.parse(settings.getItem(TOOL_PREFS_KEY)||"{}"),clean=a=>Array.isArray(a)?[...new Set(a.filter(k=>valid.has(k)))]:[];
        return {favorites:clean(p.favorites),recent:clean(p.recent).slice(0,8),chronological:clean(p.chronological||p.recent).slice(0,8),manualRecent:p.manualRecent===true};
    }catch{return {favorites:[],recent:[],chronological:[],manualRecent:false};}
}
function rememberTool(key){
    if(!toolCatalog().some(t=>t.key===key))return;
    const p=readToolPrefs();p.chronological=[key,...p.chronological.filter(k=>k!==key)].slice(0,8);
    if(!p.manualRecent||!p.recent.includes(key))p.recent=[key,...p.recent.filter(k=>k!==key)].slice(0,8);
    try{localWrite(TOOL_PREFS_KEY,p);}catch{}
}
function changeToolPrefs(fn){const p=readToolPrefs();fn(p);localWrite(TOOL_PREFS_KEY,p);}
function moveItem(a,i,step){const j=i+step;if(j>=0&&j<a.length)[a[i],a[j]]=[a[j],a[i]];}
function launchTool(key){closePopup(functionMenu);if(key==="custom")openFormulaList();else if(key==="variables")openVariableCenter();else if(key==="batchTemplates")openBatchTemplateManager();else openExtra(key);}
function renderToolQuickAccess(){
    const root=document.getElementById("toolQuickAccess"),cat=toolCatalog(),p=readToolPrefs();root.replaceChildren();
    const head=uiEl("div","quick-head");head.append(uiEl("span","","快捷工具"),uiButton("管理","quick-manage",()=>{closePopup(functionMenu);openToolManager();},"管理收藏和最近使用"));root.append(head);
    for(const [label,keys] of [["收藏工具",p.favorites.slice(0,3)],["最近使用",p.recent.filter(k=>!p.favorites.includes(k)).slice(0,3)]]){
        const group=uiEl("div","quick-section");group.append(uiEl("div","quick-label",label));
        if(!keys.length)group.append(uiEl("div","quick-empty",label==="收藏工具"?"在管理中添加常用工具":"使用工具后自动记录"));
        for(const k of keys){const t=cat.find(x=>x.key===k);if(!t)continue;const b=uiButton("","quick-tool",()=>launchTool(k));b.dataset.quickKey=k;if(t.icon)b.append(t.icon.cloneNode(true));b.append(uiEl("span","quick-tool-label",t.label));group.append(b);}
        root.append(group);
    }
}
const libraryResultTitle=document.getElementById("extraResultTitle");
let formulaView="",formulaDraft=null,formulaRun=null;
function resetLibraryLayout(){
    extraDialog.classList.remove("library-sheet","formula-editor-view","formula-keyboard-open");
    extraDialog.style.removeProperty("--formula-viewport-top");extraDialog.style.removeProperty("--formula-viewport-height");
    for(const id of ["formulaBack","formulaEdit","formulaSave"])document.getElementById(id).hidden=true;
    extraSave.hidden=extraCopy.hidden=false;libraryResultTitle.hidden=false;extraResult.hidden=false;extraFields.classList.remove("library-content");
}
function openLibraryPanel(title,view,results=false){
    releaseNativeEditor(extraDialog);closeToolKeyboard();resetLibraryLayout();
    activeExtra=view==="tools"?"toolManager":"formulaLibrary";formulaView=view;
    extraDialog.classList.add("library-sheet");extraFields.classList.add("library-content");extraDialog.classList.remove("unit-sheet");unitTabs.hidden=true;
    document.getElementById("extraTitle").textContent=title;document.getElementById("extraTitle").title=title;document.getElementById("extraHint").textContent="";
    extraFields.replaceChildren();extraResult.replaceChildren();extraStatus.textContent="";toolSupplement.hidden=true;toolSupplement.replaceChildren();
    extraSave.hidden=extraCopy.hidden=!results;libraryResultTitle.hidden=!results;extraResult.hidden=!results;
    extraDialog.classList.toggle("formula-editor-view",view==="edit");
    document.getElementById("formulaBack").hidden=!["edit","run"].includes(view);
    document.getElementById("formulaEdit").hidden=view!=="run";
    document.getElementById("formulaSave").hidden=view!=="edit";
    if(!extraDialog.open){extraDialog.showModal();focusPanel(extraDialog);}
    extraDialog.querySelector(".sheet-body").scrollTop=0;
}
function openToolManager(){
    openLibraryPanel("快捷工具","tools");const p=readToolPrefs(),cat=toolCatalog();
    const update=fn=>{const body=extraDialog.querySelector(".sheet-body"),scroll=body.scrollTop;try{changeToolPrefs(fn);openToolManager();body.scrollTop=scroll;}catch(e){extraStatus.textContent=e.message;}};
    for(const [label,key] of [["收藏顺序","favorites"],["最近使用顺序","recent"]]){
        const head=uiEl("div","library-heading",label);
        if(key==="recent")head.append(uiButton(p.manualRecent?"恢复自动排序":"自动排序中","library-action",()=>update(x=>{x.manualRecent=false;x.recent=x.chronological.slice();})));
        extraFields.append(head);const group=uiEl("div","library-group");
        if(!p[key].length)group.append(uiEl("div","library-empty","暂无记录"));
        p[key].forEach((k,i)=>{
            const t=cat.find(x=>x.key===k),r=uiEl("div","tool-pref-row");if(t.icon)r.append(t.icon.cloneNode(true));r.append(uiEl("span","tool-pref-name",t.label));
            for(const [step,txt,desc] of [[-1,"↑","上移"],[1,"↓","下移"]]){const b=uiButton(txt,"tool-pref-action",()=>update(x=>{moveItem(x[key],i,step);if(key==="recent")x.manualRecent=true;}),key==="recent"?"最近使用"+desc+t.label:desc+t.label);b.disabled=i+step<0||i+step>=p[key].length;r.append(b);}
            if(key==="favorites")r.append(uiButton("−","tool-pref-action danger",()=>update(x=>x.favorites=x.favorites.filter(y=>y!==k)),"移除收藏"+t.label));group.append(r);
        });extraFields.append(group);
    }
    extraFields.append(uiEl("div","library-heading","全部工具"));const group=uiEl("div","library-group");
    for(const t of cat){const r=uiEl("div","tool-pref-row");if(t.icon)r.append(t.icon.cloneNode(true));r.append(uiEl("span","tool-pref-name",t.label));const fav=p.favorites.includes(t.key),b=uiButton(fav?"★":"☆","tool-pref-action star",()=>update(x=>{x.favorites=fav?x.favorites.filter(k=>k!==t.key):[...x.favorites,t.key];}),(fav?"取消收藏":"收藏")+t.label);b.dataset.favoriteTool=t.key;b.setAttribute("aria-pressed",String(fav));r.append(b);group.append(r);}extraFields.append(group);
}
const FORMULA_LIMIT=100,VARIABLE_LIMIT=12,OUTPUT_LIMIT=8;
const defaultFormula=()=>({id:"starter-gap",name:"目标完成与缺口",favorite:false,variables:[{name:"实际",label:"实际值",unit:"",defaultValue:""},{name:"目标",label:"目标值",unit:"",defaultValue:""}],outputs:[{name:"完成率",expression:"实际/目标*100",unit:"%"},{name:"缺口率",expression:"(目标-实际)/目标*100",unit:"%"},{name:"差值",expression:"实际-目标",unit:""}]});
function readFormulaLibrary(){const raw=settings.getItem(FORMULA_LIBRARY_KEY);if(raw===null)return [defaultFormula()];const a=JSON.parse(raw);if(!Array.isArray(a))throw Error("公式库数据格式异常，未覆盖原数据");return a;}
function cloneFormula(f){return JSON.parse(JSON.stringify(f));}
function formulaId(){return Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,11);}
function formulaNumber(raw){
    const s=String(raw??"").trim().normalize("NFKC").replace(/−/g,"-");
    if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)||!Number.isFinite(Number(s)))throw Error("请输入有效数字");return s;
}
function compileLibraryExpression(raw,names){
    const s=String(raw).normalize("NFKC").replace(/−/g,"-").replace(/×/g,"*").replace(/÷/g,"/").trim();
    if(!s||s.length>240)throw Error("公式不能为空且最多240字符");
    const tokens=[];let pos=0,expect=true,depth=0;
    while(pos<s.length){
        const rest=s.slice(pos);let m=rest.match(/^\s+/);if(m){pos+=m[0].length;continue;}
        m=rest.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
        if(m){if(!expect)throw Error("相邻数值缺少运算符");formulaNumber(m[0]);tokens.push({kind:"literal",value:m[0]});expect=false;pos+=m[0].length;continue;}
        m=rest.match(/^[A-Za-z_\p{Script=Han}][A-Za-z_\d\p{Script=Han}]*/u);
        if(m){if(!expect)throw Error("变量之间缺少运算符");if(!names.has(m[0]))throw Error("未定义变量："+m[0]);tokens.push({kind:"variable",value:m[0]});expect=false;pos+=m[0].length;continue;}
        const ch=s[pos++];
        if(ch==="("){if(!expect)throw Error("括号前缺少运算符");if(++depth>32)throw Error("括号层级过深");}
        else if(ch===")"){if(expect||depth<1)throw Error("括号不匹配");depth--;expect=false;}
        else if(ch==="%"){if(expect)throw Error("百分号前缺少数值");}
        else if("+-".includes(ch)){expect=true;}
        else if("*/^".includes(ch)){if(expect)throw Error("运算符前缺少数值");expect=true;}
        else throw Error("不支持的公式字符："+ch);
        tokens.push({kind:"literal",value:ch});
    }
    if(expect||depth!==0)throw Error("表达式不完整");return tokens;
}
function validateFormulaTemplate(raw){
    const f=cloneFormula(raw),clean=(s,max)=>String(s??"").trim().slice(0,max);f.name=clean(f.name,60);if(!f.name)throw Error("请填写公式名称");
    if(!Array.isArray(f.variables)||f.variables.length<1||f.variables.length>VARIABLE_LIMIT||!Array.isArray(f.outputs)||f.outputs.length<1||f.outputs.length>OUTPUT_LIMIT)throw Error("变量1–12个，输出1–8个");
    const names=new Set(),outs=new Set();
    f.variables=f.variables.map(v=>{const name=String(v.name??"").trim();if(name.length>32||!/^[A-Za-z_\p{Script=Han}][A-Za-z_\d\p{Script=Han}]*$/u.test(name)||["e","E"].includes(name)||names.has(name))throw Error("变量名称无效或重复："+name);names.add(name);const d=String(v.defaultValue??"").trim();return {name,label:clean(v.label,40)||name,unit:clean(v.unit,12),defaultValue:d?formulaNumber(d):""};});
    f.outputs=f.outputs.map(o=>{const name=clean(o.name,40),expression=String(o.expression??"").trim();if(!name||outs.has(name))throw Error("输出名称不能为空或重复");outs.add(name);compileLibraryExpression(expression,names);return {name,expression,unit:clean(o.unit,12)};});
    f.favorite=!!f.favorite;f.id=f.id||formulaId();return f;
}
function evaluateLibraryFormula(template,values){
    const f=validateFormulaTemplate(template),map=new Map(f.variables.map((v,i)=>[v.name,formulaNumber(values[i]??"")])),names=new Set(map.keys());
    return f.outputs.map(o=>{const expression=compileLibraryExpression(o.expression,names).map(t=>t.kind==="variable"?"("+map.get(t.value)+")":t.value).join("");const value=evaluateExpression(expression);if(value===null||!Number.isFinite(value))throw Error(o.name+"：结果无效");return {name:o.name,value,unit:o.unit};});
}
function storeFormula(raw){const f=validateFormulaTemplate(raw),all=readFormulaLibrary(),i=all.findIndex(x=>x.id===f.id);if(i>=0)all[i]=f;else{if(all.length>=FORMULA_LIMIT)throw Error("已达100份模板上限");all.push(f);}localWrite(FORMULA_LIBRARY_KEY,all);return f;}
function removeFormula(id){localWrite(FORMULA_LIBRARY_KEY,readFormulaLibrary().filter(f=>f.id!==id));}
function openFormulaList(){
    rememberTool("custom");openLibraryPanel("公式库","list");const head=uiEl("div","library-heading");
    head.append(uiEl("span","","我的公式"),uiButton("＋ 新建","library-action",()=>openFormulaEditor({id:null,name:"",favorite:false,variables:[{name:"A",label:"",unit:"",defaultValue:""},{name:"B",label:"",unit:"",defaultValue:""}],outputs:[{name:"计算结果",expression:"A/B*100",unit:"%"}]})));extraFields.append(head);
    try{const all=readFormulaLibrary().slice().sort((a,b)=>Number(b.favorite)-Number(a.favorite));
        if(!all.length)extraFields.append(uiEl("div","library-empty","暂无公式，请新建。"));
        for(const f of all){const card=uiEl("div","formula-card");card.dataset.formulaId=f.id;card.onclick=e=>{if(!e.target.closest("button"))openFormulaRun(f);};const title=uiEl("div","formula-card-title");
            title.append(uiButton(f.name,"formula-open",()=>openFormulaRun(f)),libraryIcon("star", (f.favorite?"取消收藏":"收藏")+f.name,()=>{try{storeFormula({...f,favorite:!f.favorite});openFormulaList();}catch(e){extraStatus.textContent=e.message;}},f.favorite));card.append(title,uiEl("div","formula-summary",f.variables.length+" 个变量 · "+f.outputs.length+" 个输出"));
            for(const o of f.outputs)card.append(uiEl("div","formula-summary",o.name+" = "+o.expression+(o.unit?"  ["+o.unit+"]":"")));
            const actions=uiEl("div","formula-actions");actions.append(libraryIcon("edit","编辑",()=>openFormulaEditor(f)),libraryIcon("copy","复制",()=>openFormulaEditor({...cloneFormula(f),id:null,name:f.name+"（副本）",favorite:false})),libraryIcon("trash","删除",()=>{if(!confirm("删除公式「"+f.name+"」？历史记录仍保留。"))return;try{removeFormula(f.id);openFormulaList();}catch(e){extraStatus.textContent=e.message;}}));actions.prepend(uiEl("span","formula-card-hint","轻点卡片使用"));card.append(actions);extraFields.append(card);}
    }catch(e){extraFields.append(uiEl("div","library-empty",e.message));}
    extraFields.append(uiButton("临时公式（旧版 A / B）","library-secondary",()=>openExtra("custom")));
}
function editorField(parent,label,value,fn,attrs={}){
    const row=uiEl("label","formula-editor-row"),inp=uiEl("input","formula-editor-input");inp.type="text";inp.value=value??"";inp.autocomplete="off";inp.enterKeyHint="done";
    for(const [k,v] of Object.entries(attrs))inp.setAttribute(k,v);
    inp.oninput=()=>fn(inp.value);inp.onchange=()=>fn(inp.value);
    inp.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing&&e.keyCode!==229){e.preventDefault();releaseNativeEditor(extraDialog);queueViewportSync();}};
    row.append(uiEl("span","",label),inp);parent.append(row);
}
function openFormulaEditor(template){formulaDraft=cloneFormula(template);renderFormulaEditor();}
function renderFormulaEditor(){
    openLibraryPanel(formulaDraft.id?"编辑公式":"新建公式","edit");
    const name=uiEl("div","library-group");editorField(name,"公式名称",formulaDraft.name,v=>formulaDraft.name=v,{"data-formula-name":"","maxlength":"60"});extraFields.append(name);
    function groupFields(title,key,max,fields,blank){
        const head=uiEl("div","library-heading",title),add=uiButton("＋ 添加","library-action",()=>{formulaDraft[key].push({...blank});const y=extraDialog.querySelector(".sheet-body").scrollTop;renderFormulaEditor();extraDialog.querySelector(".sheet-body").scrollTop=y;});add.disabled=formulaDraft[key].length>=max;head.append(add);extraFields.append(head);
        formulaDraft[key].forEach((item,i)=>{const card=uiEl("div","library-group"),top=uiEl("div","formula-editor-head",title+" "+(i+1)),del=uiButton("移除","library-action danger",()=>{formulaDraft[key].splice(i,1);const y=extraDialog.querySelector(".sheet-body").scrollTop;renderFormulaEditor();extraDialog.querySelector(".sheet-body").scrollTop=y;});del.disabled=formulaDraft[key].length<=1;top.append(del);card.append(top);
            for(const [k,label,limit] of fields)editorField(card,label,item[k],x=>item[k]=x,{["data-formula-"+key]:i+":"+k,maxlength:String(limit),...(k==="defaultValue"?{inputmode:"decimal"}:{})});extraFields.append(card);});
    }
    groupFields("输入变量","variables",VARIABLE_LIMIT,[["name","变量名",32],["label","显示名称",40],["unit","单位",12],["defaultValue","默认值",40]],{name:"",label:"",unit:"",defaultValue:""});
    groupFields("输出指标","outputs",OUTPUT_LIMIT,[["name","指标名称",40],["expression","计算公式",240],["unit","结果单位",12]],{name:"",expression:"",unit:""});
    extraFields.append(uiEl("p","sheet-hint","变量名支持中文、英文、数字和下划线，不能以数字开头；使用 + − × ÷ ^ ( ) %，乘法需显式写出。单位仅为显示标签；52.3% 的变量输入 52.3，输出百分比通常需要 ×100。"));
    extraFields.append(uiButton("保存公式","library-primary",saveFormulaDraft));
}
function openFormulaRun(template,values){
    let f;try{f=validateFormulaTemplate(template);}catch(e){showTransient(e.message);return;}
    formulaRun=f;openLibraryPanel(f.name,"run",true);extraFields.append(uiEl("div","library-heading","输入变量"));
    const group=uiEl("div","library-group");
    f.variables.forEach((v,i)=>{const row=uiEl("div","sheet-row formula-value-row"),control=uiEl("span","sheet-control"),inp=uiButton("","sheet-number",()=>focusToolInput(inp));
        inp.dataset.field=String(i);inp.dataset.formulaValue=String(i);inp.setAttribute("aria-label",v.label);inp.value=String(values?.[i]??v.defaultValue??"");renderToolNumber(inp);
        control.append(inp,uiEl("span","sheet-unit",v.unit),uiButton("引用","library-action formula-history-pick",()=>openFormulaHistory(inp,v),"引用历史或常用变量"+v.label));row.append(uiEl("span","sheet-label",v.label),control);group.append(row);row.addEventListener("click",e=>{if(!e.target.closest("button"))focusToolInput(inp);});});
    extraFields.append(group,uiEl("p","sheet-hint","修改变量实时更新全部结果。"),uiButton("用此公式批量计算","library-secondary",()=>openExtra("batch",["","auto","header","formula","","",JSON.stringify(f),""])));calculateLibraryFormula();
}
function calculateLibraryFormula(){
    if(!formulaRun)return null;extraResult.replaceChildren();extraStatus.textContent="";
    try{const values=[...extraFields.querySelectorAll("[data-formula-value]")].map(e=>e.value),outputs=evaluateLibraryFormula(formulaRun,values),rows=outputs.map(o=>[o.name,formatNumber(o.value)+o.unit]);
        for(const [label,val] of rows){const row=uiEl("div","sheet-row result-row");row.append(uiEl("span","",label),uiEl("strong","",val));extraResult.append(row);}return {values,rows,outputs};
    }catch(e){extraResult.append(uiEl("div","sheet-placeholder",e.message));return null;}
}
async function saveFormulaCalculation(){
    if(formulaView!=="run")return;const r=calculateLibraryFormula();if(!r)return;const template=cloneFormula(formulaRun);
    try{await addHistory({type:"extra",expression:template.name+"："+template.variables.map((v,i)=>v.label+"="+r.values[i]+v.unit).join(" / "),result:r.rows.map(x=>x.join("：")).join("；"),createdAt:Date.now(),metadata:{key:"formulaLibrary",template,values:r.values,outputs:r.outputs}});extraStatus.textContent="已保存计算记录";}catch{extraStatus.textContent="历史保存失败";}
}
const formulaHistoryDialog=document.getElementById("formulaHistoryDialog"),formulaHistorySearch=document.getElementById("formulaHistorySearch"),formulaHistoryList=document.getElementById("formulaHistoryList");
let formulaHistoryItems=[],referenceAction=null,formulaHistoryUnit="",formulaHistoryLimit=50,formulaHistoryRequest=0,referenceMode="history",referenceLoading=false;
function numericHistoryEntries(items){
    const out=[];
    for(const item of items){
        if(item.type==="basic"&&Number.isFinite(item.rawResult)){out.push({label:historyExpression(item),value:String(item.rawResult),unit:"",time:item.createdAt});continue;}
        if(item.metadata?.key==="formulaLibrary"&&Array.isArray(item.metadata.outputs)){for(const o of item.metadata.outputs)if(Number.isFinite(o.value))out.push({label:item.metadata.template.name+" · "+o.name,value:String(o.value),unit:String(o.unit||""),time:item.createdAt});continue;}
        const m=String(item.result??"").trim().match(/^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*(%|pp|元|倍|天|岁|小时|分钟|秒)?$/);
        if(m&&Number.isFinite(Number(m[1].replaceAll(",",""))))out.push({label:historyExpression(item),value:m[1].replaceAll(",",""),unit:m[2]||"",time:item.createdAt});
    }return out;
}
function renderFormulaHistory(){
    const q=formulaHistorySearch.value.trim().toLowerCase();formulaHistoryList.replaceChildren();let source=[];
    try{source=referenceMode==="variables"?readSavedVariables().sort((a,b)=>Number(b.favorite)-Number(a.favorite)||b.updatedAt-a.updatedAt).map(v=>({label:v.name,value:v.value,unit:v.unit,time:v.updatedAt,category:v.category,note:v.note,favorite:v.favorite})):formulaHistoryItems;}catch(e){formulaHistoryList.append(uiEl("div","library-empty",e.message));return;}
    const items=source.filter(x=>[x.label,x.category,x.note,x.value+x.unit].join(" ").toLowerCase().includes(q));
    if(referenceMode==="history"&&referenceLoading){formulaHistoryList.append(uiEl("div","library-empty","正在读取历史…"));return;}
    for(const item of items.slice(0,formulaHistoryLimit)){const b=uiButton("","formula-history-item",()=>{
        if(!referenceAction)return;
        if(formulaHistoryUnit!==null&&item.unit&&item.unit!==formulaHistoryUnit&&!confirm("来源单位为 "+item.unit+"，目标单位为 "+(formulaHistoryUnit||"无单位")+"。仍按原数值填入？"))return;
        const apply=referenceAction;formulaHistorySearch.blur();formulaHistoryDialog.close();apply(item);
    });b.append(uiEl("span","formula-history-label",(item.favorite?"★ ":"")+item.label),uiEl("strong","",formatNumber(Number(item.value))+item.unit),uiEl("small","",referenceMode==="variables"?[item.category,item.note].filter(Boolean).join(" · "):dateGroup(item.time)+" "+timeText(item.time)));formulaHistoryList.append(b);}
    if(!items.length)formulaHistoryList.append(uiEl("div","library-empty",referenceMode==="variables"?"暂无匹配的常用变量":"暂无可填入的数字结果"));
    if(items.length>formulaHistoryLimit)formulaHistoryList.append(uiButton("加载更多","library-secondary",()=>{formulaHistoryLimit+=50;renderFormulaHistory();}));
}
function switchReferenceMode(mode){referenceMode=mode;formulaHistoryLimit=50;document.querySelectorAll("[data-reference-mode]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.referenceMode===mode)));formulaHistorySearch.placeholder=mode==="variables"?"搜索名称、分类、备注":"搜索公式、结果";renderFormulaHistory();}
async function openReferencePicker(apply,unit="",mode="history"){
    if(extraDialog.open){releaseNativeEditor(extraDialog);closeToolKeyboard();}
    referenceAction=apply;formulaHistoryUnit=unit;formulaHistoryLimit=50;formulaHistorySearch.value="";formulaHistoryItems=[];referenceLoading=true;
    formulaHistoryDialog.showModal();focusPanel(formulaHistoryDialog);switchReferenceMode(mode);const request=++formulaHistoryRequest;
    try{const items=await getHistory();if(request!==formulaHistoryRequest||!formulaHistoryDialog.open)return;formulaHistoryItems=numericHistoryEntries(items);referenceLoading=false;renderFormulaHistory();}catch{if(request===formulaHistoryRequest&&formulaHistoryDialog.open){referenceLoading=false;if(referenceMode==="history")formulaHistoryList.replaceChildren(uiEl("div","library-empty","历史读取失败"));}}
}
function openFormulaHistory(target,variable){return openReferencePicker(item=>{if(!target.isConnected)return;target.value=item.value;renderToolNumber(target);calculateLibraryFormula();},variable.unit,"history");}
document.querySelectorAll("[data-reference-mode]").forEach(b=>b.onclick=()=>switchReferenceMode(b.dataset.referenceMode));
document.getElementById("closeFormulaHistory").onclick=()=>{formulaHistorySearch.blur();formulaHistoryDialog.close();};
formulaHistorySearch.oninput=()=>{formulaHistoryLimit=50;renderFormulaHistory();};
formulaHistoryDialog.addEventListener("close",()=>{if(formulaHistoryDialog.open)return;formulaHistoryRequest++;referenceAction=null;formulaHistoryItems=[];referenceLoading=false;formulaHistoryList.replaceChildren();});
/* V0.17.2 — local value snapshots and reusable batch configurations. */
const SAVED_VARIABLES_KEY="calclab-saved-variables",BATCH_TEMPLATES_KEY="calclab-batch-templates",REUSE_LIMIT=100;
function reusableText(x,max,label,required=false){if(typeof x!=="string"||x.length>max||required&&!x.trim())throw Error(label+"格式无效");return x.trim();}
function reusableNumber(x){const v=formulaNumber(x);if(v.length>40||Math.abs(Number(v))>1e15)throw Error("数值绝对值不能超过 1e15，最多40字符");return v;}
function validateSavedVariable(x){
    if(!x||typeof x!=="object"||typeof x.favorite!=="boolean"||!Number.isFinite(x.updatedAt)||x.updatedAt<0||x.updatedAt>8640000000000000)throw Error("变量格式无效");
    return {id:reusableText(x.id,150,"变量ID",true),name:reusableText(x.name,60,"名称",true),value:reusableNumber(x.value),unit:reusableText(x.unit,20,"单位"),category:reusableText(x.category,30,"分类"),note:reusableText(x.note,240,"备注"),favorite:x.favorite,updatedAt:x.updatedAt};
}
function readReusable(key,validate){const raw=settings.getItem(key);if(raw===null)return [];const rows=JSON.parse(raw);if(!Array.isArray(rows)||rows.length>REUSE_LIMIT)throw Error("本地数据格式异常，未覆盖原数据");const seen=new Set();return rows.map(x=>{const v=validate(x);if(seen.has(v.id))throw Error("本地数据ID重复");seen.add(v.id);return v;});}
function readSavedVariables(){return readReusable(SAVED_VARIABLES_KEY,validateSavedVariable);}
function readBatchTemplates(){return readReusable(BATCH_TEMPLATES_KEY,validateBatchTemplate);}
let reusableWriteBusy=false;
async function writeReusable(key,rows){
    if(reusableWriteBusy)throw Error("正在保存，请稍后重试");
    if(rows.length>REUSE_LIMIT)throw Error("最多保存"+REUSE_LIMIT+"项");
    const raw=JSON.stringify(rows);if(new Blob([raw]).size>1024*1024)throw Error("配置数据超过1 MB，请整理后再保存");
    reusableWriteBusy=true;try{const backup=await makeBackup();backup.settings[key]=raw;if(new Blob([JSON.stringify(backup)]).size>BACKUP_MAX-1024)throw Error("备份容量不足，请先导出并整理历史记录");localWrite(key,rows);}finally{reusableWriteBusy=false;}
}
async function saveVariable(x){
    const v=validateSavedVariable({...x,id:x.id||formulaId(),updatedAt:Date.now()}),all=readSavedVariables(),i=all.findIndex(a=>a.id===v.id);
    if(all.some(a=>a.id!==v.id&&a.name.normalize("NFKC").toLowerCase()===v.name.normalize("NFKC").toLowerCase()))throw Error("已有同名变量");
    if(i<0)all.push(v);else all[i]=v;await writeReusable(SAVED_VARIABLES_KEY,all);return v;
}
function constantSnapshot(v){return "c:"+JSON.stringify({name:v.name,value:v.value,unit:v.unit});}
function validBatchConstant(raw){
    if(typeof raw!=="string"||!raw.startsWith("c:")||raw.length>512)return null;
    try{const x=JSON.parse(raw.slice(2)),c={name:reusableText(x.name,60,"常量名",true),value:reusableNumber(x.value),unit:reusableText(x.unit,20,"常量单位")};return constantSnapshot(c)===raw?c:null;}catch{return null;}
}
function constantForVariable(raw,v){const c=validBatchConstant(raw);if(!c)throw Error("常量快照无效");if(c.unit&&v.unit&&c.unit.normalize("NFKC").toLowerCase()!==v.unit.normalize("NFKC").toLowerCase())throw Error(v.label+"：常量单位 "+c.unit+" 与变量单位 "+v.unit+" 不一致");return c.value;}
function insertMainReference(item){
    if(extraDialog.open)closeToolSheet();editCalc(()=>{if(committed)clearCalc();const n=Number(item.value);if(!Number.isFinite(n))throw Error("无效数值");insertAtomic(makeToken("number",formatNumber(n),String(n),{atomic:true}));});showTransient("已引用 "+item.label);
}
function openVariableCenter(){
    rememberTool("variables");openLibraryPanel("常用变量","variables");const head=uiEl("div","library-heading");head.append(uiEl("span","","我的变量"),uiButton("＋ 新建","library-action",()=>openVariableEditor()));extraFields.append(head);
    const search=uiEl("input","reuse-search");search.type="search";search.placeholder="搜索名称、分类或备注";search.setAttribute("aria-label","搜索常用变量");const filter=uiEl("select","reuse-filter");filter.setAttribute("aria-label","变量分类");const controls=uiEl("div","reuse-controls");controls.append(search,filter);extraFields.append(controls);
    const list=uiEl("div","reuse-list");extraFields.append(list);
    extraFields.append(uiButton("从历史引用到计算器","library-secondary",()=>openReferencePicker(insertMainReference,"","history")));
    try{
        const all=readSavedVariables();filter.add(new Option("全部分类","all"));filter.add(new Option("★ 收藏","favorite"));for(const c of [...new Set(all.map(v=>v.category).filter(Boolean))])filter.add(new Option(c,"cat:"+c));
        const draw=()=>{list.replaceChildren();const q=search.value.trim().toLowerCase(),rows=all.filter(v=>(filter.value==="all"||filter.value==="favorite"&&v.favorite||filter.value==="cat:"+v.category)&&[v.name,v.category,v.note,v.value,v.unit].join(" ").toLowerCase().includes(q)).sort((a,b)=>Number(b.favorite)-Number(a.favorite)||b.updatedAt-a.updatedAt);
            for(const v of rows){const card=uiEl("div","reuse-card"),top=uiEl("div","reuse-card-top"),name=uiEl("div","reuse-card-name",v.name),val=uiEl("strong","reuse-card-value",formatNumber(Number(v.value))+v.unit);top.append(name,val);card.append(top);if(v.category||v.note)card.append(uiEl("div","formula-summary",[v.category,v.note].filter(Boolean).join(" · ")));
                const actions=uiEl("div","reuse-actions"),use=uiButton("引用到计算器","library-action",()=>{if(v.unit&&!confirm("按原数值 "+v.value+" 填入计算器，不进行单位换算？"))return;insertMainReference({...v,label:v.name});});
                actions.append(use,libraryIcon("star",(v.favorite?"取消收藏":"收藏")+v.name,async()=>{try{await saveVariable({...v,favorite:!v.favorite});openVariableCenter();}catch(e){extraStatus.textContent=e.message;}},v.favorite),libraryIcon("edit","编辑"+v.name,()=>openVariableEditor(v)),libraryIcon("trash","删除"+v.name,async()=>{if(!confirm("删除变量「"+v.name+"」？历史及模板中的快照不受影响。"))return;try{await writeReusable(SAVED_VARIABLES_KEY,readSavedVariables().filter(x=>x.id!==v.id));openVariableCenter();}catch(e){extraStatus.textContent=e.message;}}));card.append(actions);list.append(card);}
            if(!rows.length)list.append(uiEl("div","library-empty",all.length?"没有匹配的变量":"暂无常用变量，点击新建保存数值。"));};search.oninput=filter.onchange=draw;draw();
    }catch(e){list.append(uiEl("div","library-empty",e.message));}
}
function openVariableEditor(existing=null){
    openLibraryPanel(existing?"编辑变量":"新建变量","variables");extraDialog.classList.add("formula-editor-view");
    const draft=existing?{...existing}:{id:"",name:"",value:"",unit:"",category:"",note:"",favorite:false},group=uiEl("div","library-group");
    for(const [key,label,max] of [["name","名称",60],["value","数值",40],["unit","单位",20],["category","分类",30],["note","备注",240]])editorField(group,label,draft[key],v=>draft[key]=v,{"data-variable-field":key,maxlength:String(max),...(key==="value"?{inputmode:"decimal"}:{})});
    extraFields.append(group,uiEl("p","sheet-hint","填入原始数值与单位，例如 12.5 和 %；引用时使用数值 12.5，不自动换算。"),uiButton("从历史填入数值","library-secondary",()=>openReferencePicker(item=>{draft.value=item.value;draft.unit=item.unit;for(const key of ["value","unit"])group.querySelector('[data-variable-field="'+key+'"]').value=draft[key];},null,"history")));
    const save=uiButton("保存变量","library-primary",async()=>{if(save.disabled)return;save.disabled=true;try{await saveVariable(draft);openVariableCenter();extraStatus.textContent="已保存变量";}catch(e){extraStatus.textContent=e.message;}finally{save.disabled=false;}});
    extraFields.append(save,uiButton("取消","library-secondary",openVariableCenter));
}
function validateBatchTemplate(x){
    if(!x||typeof x!=="object"||!batchDelimiters.some(d=>d[0]===x.delimiter)||!["header","data"].includes(x.header)||!batchOperations.some(a=>a[0]===x.op)||x.op==="inspect"||!Number.isInteger(x.width)||x.width<1||x.width>BATCH_MAX_COLS||!Array.isArray(x.mapping)||!Number.isFinite(x.updatedAt)||x.updatedAt<0||x.updatedAt>8640000000000000)throw Error("批量模板格式无效");
    const f=x.op==="formula"?batchFormulaSnapshot(reusableText(x.formula,24000,"公式快照",true)):null,n=f?f.variables.length:x.op==="summary"?1:2;if(x.mapping.length!==n)throw Error("模板映射数量无效");
    const mapping=x.mapping.map(m=>{if(f&&validBatchConstant(m))return m;if(!m||typeof m!=="object"||!Number.isInteger(m.index)||m.index<0||m.index>=x.width||typeof m.name!=="string"||m.name.length>64000||typeof m.unique!=="boolean")throw Error("模板列映射无效");return {index:m.index,name:m.name,unique:m.unique};});
    return {id:reusableText(x.id,150,"模板ID",true),name:reusableText(x.name,60,"模板名称",true),delimiter:x.delimiter,header:x.header,op:x.op,width:x.width,formula:f?JSON.stringify(f):"",mapping,updatedAt:x.updatedAt};
}
function makeBatchTemplate(values,name){
    const m=batchModel(values),op=values[3];if(op==="inspect"||m.pending)throw Error("请先选择计算方式并完成映射");
    const columns=op==="formula"?batchFormulaMap(values[7],m.template,m.table):op==="summary"?[values[4]]:[values[4],values[5]];
    const norm=x=>String(x).normalize("NFKC").trim().toLowerCase(),names=m.table.headers.slice(0,m.table.expected).map(norm);
    const mapping=columns.map(x=>validBatchConstant(x)?x:{index:+x,name:m.table.headers[+x],unique:names.filter(h=>h===names[+x]).length===1&&!/^列 [A-Z]{1,2}$/.test(m.table.headers[+x])});
    return validateBatchTemplate({id:formulaId(),name,delimiter:values[1],header:values[2],op,width:m.table.expected,formula:op==="formula"?values[6]:"",mapping,updatedAt:Date.now()});
}
function remapBatchTemplate(t,table){
    const key=x=>String(x).normalize("NFKC").trim().toLowerCase(),names=table.headers.slice(0,table.expected).map(key);
    return t.mapping.map(m=>{if(validBatchConstant(m))return m;if(t.header==="data")return table.expected===t.width?String(m.index):"";if(!m.unique)return "";const matches=names.map((v,i)=>v===key(m.name)?String(i):null).filter(x=>x!==null);return matches.length===1?matches[0]:"";});
}
async function saveBatchTemplate(t){const v=validateBatchTemplate({...t,updatedAt:Date.now()}),all=readBatchTemplates(),i=all.findIndex(x=>x.id===v.id);if(all.some(x=>x.id!==v.id&&x.name.normalize("NFKC").toLowerCase()===v.name.normalize("NFKC").toLowerCase()))throw Error("已有同名模板");if(i<0)all.push(v);else all[i]=v;await writeReusable(BATCH_TEMPLATES_KEY,all);return v;}
function openBatchFromTemplate(template,raw=""){const t=validateBatchTemplate(template);openExtra("batch",[raw,t.delimiter,t.header,t.op,"","",t.formula,""],t);}
function saveCurrentBatchTemplate(){
    try{const values=fxInputs().map(e=>e.value),draft=makeBatchTemplate(values,"未命名模板");openBatchTemplateEditor(draft,values,true);}catch(e){extraStatus.textContent=e.message;showTransient(e.message);}
}
function openBatchTemplateEditor(draft,returnValues,isNew=false){
    openLibraryPanel(isNew?"保存批量模板":"重命名模板","batchTemplates");extraDialog.classList.add("formula-editor-view");
    let name=isNew?"":draft.name;const group=uiEl("div","library-group");editorField(group,"模板名称",name,v=>name=v,{"data-batch-template-name":"",maxlength:"60"});extraFields.append(group,uiEl("p","sheet-hint","仅保存计算方式、公式快照和列映射，不保存原始表格。新数据按唯一同名列匹配；无表头时，仅在列数一致时按列号恢复。"));
    const back=()=>isNew?openExtra("batch",returnValues):openBatchTemplateManager(returnValues);
    const save=uiButton("保存模板","library-primary",async()=>{if(save.disabled)return;save.disabled=true;try{await saveBatchTemplate({...draft,name});back();extraStatus.textContent="已保存批量模板";showTransient("已保存批量模板");}catch(e){extraStatus.textContent=e.message;}finally{save.disabled=false;}});
    extraFields.append(save,uiButton("取消","library-secondary",back));
}
function openBatchTemplateManager(returnValues=null){
    rememberTool("batchTemplates");openLibraryPanel("批量模板","batchTemplates");const search=uiEl("input","reuse-search");search.type="search";search.placeholder="搜索模板名称";search.setAttribute("aria-label","搜索批量模板");extraFields.append(search);const list=uiEl("div","reuse-list");extraFields.append(list);
    if(returnValues)extraFields.append(uiButton("返回当前表格","library-secondary",()=>openExtra("batch",returnValues)));else extraFields.append(uiButton("前往表格批量计算","library-secondary",()=>openExtra("batch")));
    try{const all=readBatchTemplates().sort((a,b)=>b.updatedAt-a.updatedAt),draw=()=>{list.replaceChildren();const rows=all.filter(t=>t.name.toLowerCase().includes(search.value.trim().toLowerCase()));for(const t of rows){const card=uiEl("div","reuse-card"),top=uiEl("div","reuse-card-top");top.append(uiEl("div","reuse-card-name",t.name),uiEl("span","formula-summary",batchOperations.find(x=>x[0]===t.op)[1]));card.append(top,uiEl("div","formula-summary",t.mapping.map(m=>validBatchConstant(m)?"常量："+validBatchConstant(m).name:m.name).join(" / ")));const actions=uiEl("div","reuse-actions");actions.append(uiButton("使用模板","library-action",()=>openBatchFromTemplate(t,returnValues?.[0]||"")),libraryIcon("edit","重命名"+t.name,()=>openBatchTemplateEditor(t,returnValues)),libraryIcon("trash","删除"+t.name,async()=>{if(!confirm("删除模板「"+t.name+"」？"))return;try{await writeReusable(BATCH_TEMPLATES_KEY,readBatchTemplates().filter(x=>x.id!==t.id));openBatchTemplateManager(returnValues);}catch(e){extraStatus.textContent=e.message;}}));card.append(actions);list.append(card);}if(!rows.length)list.append(uiEl("div","library-empty","暂无匹配模板，可在表格批量计算中保存。"));};search.oninput=draw;draw();}catch(e){list.append(uiEl("div","library-empty",e.message));}
}

/* V0.14.3: explicit icon navigation and visual viewport-aware formula editor. */
const libraryIconPaths={
    back:'<path d="m15 5-7 7 7 7"/>',
    edit:'<path d="m14 5 5 5M4 20l4.5-1 12-12-3.5-3.5-12 12L4 20Z"/>',
    save:'<path d="m5 12 4 4L19 6"/>',
    record:'<path d="M5 3h12l4 4v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2Z"/><path d="M7 3v6h10V3M7 21v-8h10v8"/>',
    copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/>',
    star:'<path d="m12 3 2.8 5.7 6.3.9-4.5 4.4 1.1 6.2-5.7-3-5.7 3 1.1-6.2-4.5-4.4 6.3-.9Z"/>'
};
function setLibraryIcon(b,key,filled=false){
    b.innerHTML='<svg viewBox="0 0 24 24" fill="'+(filled?"currentColor":"none")+'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+libraryIconPaths[key]+'</svg>';b.title=b.getAttribute("aria-label")||"";
}
function libraryIcon(key,label,fn,filled=false){const b=uiButton("","library-icon"+(key==="trash"?" danger":key==="star"?" star":""),fn,label);setLibraryIcon(b,key,filled);return b;}
function saveFormulaDraft(){
    try{releaseNativeEditor(extraDialog);const saved=storeFormula(formulaDraft);openFormulaRun(saved);extraStatus.textContent="公式已保存";}
    catch(e){extraStatus.textContent=e.message;const body=extraDialog.querySelector(".sheet-body");body.scrollTop=body.scrollHeight;}
}
for(const [id,key,fn] of [["formulaBack","back",openFormulaList],["formulaEdit","edit",()=>openFormulaEditor(formulaRun)],["formulaSave","save",saveFormulaDraft]]){const b=document.getElementById(id);setLibraryIcon(b,key);b.onclick=fn;}
setLibraryIcon(extraSave,"record");setLibraryIcon(extraCopy,"copy");
let formulaViewportFrame=0;
function syncFormulaViewport(){
    const panel=extraDialog,v=window.visualViewport;
    if(!panel.open||!(panel.classList.contains("formula-editor-view")||!!extraFields.querySelector("textarea")||["chain","structure","ratio"].includes(activeExtra))||!matchMedia("(max-width:767px)").matches)return;
    const active=document.activeElement,editing=panel.contains(active)&&active.matches(".formula-editor-input,#extraFields textarea,#extraFields input[type=text]");
    const layoutHeight=window.innerHeight,visibleHeight=Math.floor(v?.height||layoutHeight),offset=Math.max(0,v?.offsetTop||0);
    const safe=parseFloat(getComputedStyle(document.querySelector(".mobile-calculator")).paddingTop)||0;
    // Keep the sheet in the actual visual viewport; don't subtract the keyboard twice.
    const inset=offset>safe?4:Math.max(4,safe-offset+4);
    if(editing||panel.classList.contains("formula-keyboard-open")&&visibleHeight<layoutHeight-80){
        panel.classList.add("formula-keyboard-open");
        panel.style.setProperty("--formula-viewport-top",(offset+inset)+"px");
        panel.style.setProperty("--formula-viewport-height",Math.max(120,visibleHeight-inset-4)+"px");
        if(editing){const body=panel.querySelector(".sheet-body"),r=active.getBoundingClientRect(),b=body.getBoundingClientRect();
            if(r.bottom>b.bottom-10)body.scrollTop+=r.bottom-b.bottom+14;
            else if(r.top<b.top+8)body.scrollTop-=b.top-r.top+12;
        }
    }else{panel.classList.remove("formula-keyboard-open");panel.style.removeProperty("--formula-viewport-top");panel.style.removeProperty("--formula-viewport-height");}
}
function queueFormulaViewport(){if(!formulaViewportFrame)formulaViewportFrame=requestAnimationFrame(()=>{formulaViewportFrame=0;syncFormulaViewport();});}
extraDialog.addEventListener("focusin",queueFormulaViewport);
extraDialog.addEventListener("focusout",queueFormulaViewport);
window.visualViewport?.addEventListener("resize",queueFormulaViewport,{passive:true});
window.visualViewport?.addEventListener("scroll",queueFormulaViewport,{passive:true});
window.addEventListener("resize",queueFormulaViewport,{passive:true});
extraDialog.addEventListener("close",()=>{if(!extraDialog.open)resetLibraryLayout();});

/* V0.14: history management and portable local data backup. No startup database reads added. */
const historySearch=document.getElementById("historySearch"),historyCategory=document.getElementById("historyCategory"),historyFavoriteFilter=document.getElementById("historyFavoriteFilter"),historyManageStatus=document.getElementById("historyManageStatus");
let managedHistory=[],historySelecting=false,historyFavoritesOnly=false,historySelected=new Set(),pendingHistoryDelete=null,historyNoteId=null;
const historyNoteDialog=document.getElementById("historyNoteDialog"),historyNoteText=document.getElementById("historyNoteText");
const historyCategoryNames={basic:"基础 / 科学",metric:"指标计算",date:"日期时间",finance:"金融消费",daily:"日常生活",convert:"单位换算",formula:"公式库",other:"其他"};
function classifyHistory(item){
    if(item.type==="basic")return "basic";if(item.type==="metric")return "metric";
    const k=item.metadata?.key;
    if(["metric","gap","share",...Object.keys(proConfigs)].includes(k))return "metric";
    if(["dateadd","datediff","year","age","countdown","life","workdays","timediff","timezone","zonedDuration","lunar"].includes(k))return "date";
    if(["loan","prepayment","reverse","irr","discount","discountReverse","deposit","shopping","unitprice","position","breakeven","grid","investment","multiDiscount","shoppingCompare"].includes(k))return "finance";
    if(["splitbill","fuel","electric"].includes(k))return "daily";
    if(["unit","rmb","exchange"].includes(k))return "convert";
    if(["custom","formulaLibrary"].includes(k))return "formula";return "other";
}
function filterManagedHistory(items=managedHistory,query=historySearch.value,category=historyCategory.value,favorite=historyFavoritesOnly){
    const q=String(query).trim().toLowerCase();
    return items.filter(i=>(category==="all"||classifyHistory(i)===category)&&(!favorite||i.favorite===true)&&(!q||[i.expression,i.result,i.rawResult,i.note,historyExpression(i),historyResult(i),historyCategoryNames[classifyHistory(i)],dateGroup(i.createdAt),new Date(i.createdAt).toLocaleDateString()].join(" ").toLowerCase().includes(q)));
}
function resetHistoryManager(){
    historySearch.value="";historyCategory.value="all";historySelecting=false;historyFavoritesOnly=false;historySelected.clear();managedHistory=[];historyManageStatus.textContent="";renderManagedHistory();
}
function setHistoryConfirm(batch){
    confirmDialog.querySelector("h2").textContent=batch?"删除所选记录？":"清空全部历史？";
    confirmDialog.querySelector("p").textContent=batch?"将删除 "+pendingHistoryDelete.length+" 条选中记录。删除前将创建本地恢复点。":"只删除本设备中的 CalcLab 历史记录。清空前将创建本地恢复点。";
    document.getElementById("confirmClearBtn").textContent=batch?"确认删除":"确认清空";
}
function historyTransaction(work){
    return openDb().then(db=>new Promise((resolve,reject)=>{
        const tx=db.transaction(HISTORY_STORE,"readwrite"),store=tx.objectStore(HISTORY_STORE);
        tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error||Error("历史写入失败"));
        try{work(store,tx);}catch(e){try{tx.abort();}catch{}reject(e);}
    }));
}
async function updateHistoryRecord(id,patch){
    await historyTransaction(store=>{const req=store.get(id);req.onsuccess=()=>{if(req.result)store.put({...req.result,...patch});};});
    await refreshHistory();
}
async function deleteHistoryBatch(ids){
    await historyTransaction(store=>{for(const id of ids)store.delete(id);});await refreshHistory().catch(()=>showTransient("历史已删除，显示待刷新"));
}
function openHistoryNote(item){
    historyNoteId=item.id;historyNoteText.value=item.note||"";document.getElementById("historyNoteStatus").textContent="";
    historyNoteDialog.showModal();focusPanel(historyNoteDialog);
}
function managedHistoryRow(item){
    const row=uiEl("div","history-row managed-history-row");row.dataset.historyId=String(item.id);
    if(historySelecting){
        const box=uiEl("input","history-check");box.type="checkbox";box.checked=historySelected.has(item.id);box.setAttribute("aria-label","选择 "+historyExpression(item));box.onclick=e=>e.stopPropagation();box.onchange=()=>{box.checked?historySelected.add(item.id):historySelected.delete(item.id);syncHistorySelection();};row.append(box);
    }
    const main=uiEl("div","history-main"),expr=uiEl("div","history-expression",historyExpression(item)),meta=uiEl("div","history-time",timeText(item.createdAt)+" · "+historyCategoryNames[classifyHistory(item)]),ans=uiEl("div","history-result",historyResult(item)),right=uiEl("div","history-right");
    main.append(ans,expr);row.append(main,right);
    if(!historySelecting){
        const actions=uiEl("div","history-row-actions");
        const fav=libraryIcon("star",item.favorite?"取消收藏记录":"收藏记录",async()=>{try{await updateHistoryRecord(item.id,{favorite:!item.favorite});}catch{historyManageStatus.textContent="收藏保存失败";}},item.favorite===true);
        fav.classList.toggle("history-star-active",item.favorite===true);fav.setAttribute("aria-pressed",String(item.favorite===true));
        const note=libraryIcon("edit","编辑备注",()=>openHistoryNote(item)),del=libraryIcon("trash","删除记录",()=>{pendingHistoryDelete=[item.id];setHistoryConfirm(true);confirmDialog.showModal();focusPanel(confirmDialog);});
        note.classList.toggle("history-has-note",!!item.note);actions.append(fav,note,del);right.append(actions);
    }
    right.append(meta);
    row.onclick=e=>{if(e.target.closest("button,input")||Date.now()<historyHoldSuppressUntil)return;if(historySelecting){historySelected.has(item.id)?historySelected.delete(item.id):historySelected.add(item.id);row.querySelector("input").checked=historySelected.has(item.id);syncHistorySelection();}else{historySearch.blur();restoreHistory(item);}};
    if(!historySelecting)bindHistoryPreview(row,item);
    return row;
}
function syncHistorySelection(){
    const current=filterManagedHistory(),available=new Set(current.map(i=>i.id));
    for(const id of historySelected)if(!available.has(id))historySelected.delete(id);
    document.getElementById("historySelectedCount").textContent="已选 "+historySelected.size+" 条";
    document.getElementById("historyDeleteSelected").disabled=!historySelected.size;
    document.getElementById("historySelectAll").textContent=current.length&&current.every(i=>historySelected.has(i.id))?"取消全选":"全选";
}
function renderManagedHistory(){
    hideHistoryHover();
    const items=filterManagedHistory(),scroll=document.getElementById("fullHistory"),top=scroll.scrollTop;
    document.getElementById("historyCount").textContent=items.length+" / "+managedHistory.length+" 条";
    document.getElementById("historySelection").hidden=!historySelecting;
    document.getElementById("historySelectMode").setAttribute("aria-pressed",String(historySelecting));
    document.getElementById("historySelectMode").textContent=historySelecting?"完成":"选择";
    historyFavoriteFilter.setAttribute("aria-pressed",String(historyFavoritesOnly));historyFavoriteFilter.textContent=historyFavoritesOnly?"★ 收藏":"☆ 收藏";
    syncHistorySelection();fullHistoryEl.replaceChildren();
    if(!items.length)fullHistoryEl.append(uiEl("div","empty-history",managedHistory.length?"没有符合筛选的记录":"还没有计算历史"));
    for(const g of groupHistory(items)){const section=uiEl("section","history-group");section.append(uiEl("div","history-group-title",g.label),...g.items.map(managedHistoryRow));fullHistoryEl.append(section);}
    scroll.scrollTop=top;
}
historySearch.oninput=()=>{historySelected.clear();renderManagedHistory();};
historyCategory.onchange=()=>{historySelected.clear();renderManagedHistory();};
historyFavoriteFilter.onclick=()=>{historyFavoritesOnly=!historyFavoritesOnly;historySelected.clear();renderManagedHistory();};
document.getElementById("historySelectMode").onclick=()=>{historySelecting=!historySelecting;historySelected.clear();renderManagedHistory();};
document.getElementById("historySelectAll").onclick=()=>{const items=filterManagedHistory();if(items.every(i=>historySelected.has(i.id)))historySelected.clear();else historySelected=new Set(items.map(i=>i.id));renderManagedHistory();};
document.getElementById("historyDeleteSelected").onclick=()=>{if(!historySelected.size)return;pendingHistoryDelete=[...historySelected];setHistoryConfirm(true);confirmDialog.showModal();focusPanel(confirmDialog);};
document.getElementById("cancelHistoryNote").onclick=()=>{historyNoteText.blur();historyNoteDialog.close();};
document.getElementById("saveHistoryNote").onclick=async e=>{const b=e.currentTarget;b.disabled=true;try{await updateHistoryRecord(historyNoteId,{note:historyNoteText.value.trim().slice(0,500)});historyNoteText.blur();historyNoteDialog.close();}catch{document.getElementById("historyNoteStatus").textContent="备注保存失败";}finally{b.disabled=false;}};
historyDialog.addEventListener("close",()=>{if(historyDialog.open)return;historySearch.blur();managedHistory=[];fullHistoryEl.replaceChildren();historySelected.clear();});
function csvCell(value){let s=String(value??"");if(/^[\s\u0000-\u001f]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
function historyCsv(items){
    const header=["时间","分类","公式","结果","原始数值","收藏","备注"],rows=items.map(i=>[new Date(i.createdAt).toISOString(),historyCategoryNames[classifyHistory(i)],i.expression,i.result,Number.isFinite(i.rawResult)?i.rawResult:"",i.favorite?"是":"否",i.note||""]);
    return "\uFEFF"+[header,...rows].map(r=>r.map(csvCell).join(",")).join("\r\n");
}
function downloadLocalFile(name,contents,type){
    const url=URL.createObjectURL(new Blob([contents],{type})),a=uiEl("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
document.getElementById("exportHistoryCsv").onclick=()=>{
    const items=filterManagedHistory().filter(i=>!historySelecting||!historySelected.size||historySelected.has(i.id));
    if(!items.length){historyManageStatus.textContent="没有可导出的记录";return;}
    downloadLocalFile("CalcLab-history-"+todayISO()+".csv",historyCsv(items),"text/csv;charset=utf-8");historyManageStatus.textContent="已发起 CSV 导出（"+items.length+" 条）";
};
/* Explicit whitelist: do not import unrelated data or credentials from the origin. */
const BACKUP_KEYS=["calclab-decimals","calclab-history-size","calclab-grouping","calclab-angle-mode","calclab-memory","calclab-last-answer","calclab-countdowns","calclab-life-profiles","calclab-life-selected","calclab-life-profile","calclab-tool-prefs","calclab-formula-library",SAVED_VARIABLES_KEY,BATCH_TEMPLATES_KEY];
const OPTIONAL_BACKUP_KEYS=new Set([SAVED_VARIABLES_KEY,BATCH_TEMPLATES_KEY]);
const BACKUP_MAX=8*1024*1024;
function backupSettings(){return Object.fromEntries(BACKUP_KEYS.map(k=>[k,localStorage.getItem(k)]));}
async function guardBatchBackup(entry){const backup=await makeBackup();const bytes=new Blob([JSON.stringify(backup),JSON.stringify(entry)]).size;if(bytes>BACKUP_MAX-1024)throw Error("历史备份即将超过8 MB可恢复上限；请先导出表格或整理历史，本次未保存");}
async function makeBackup(){return {format:"CalcLab-backup",schemaVersion:1,appVersion:APP_VERSION,exportedAt:new Date().toISOString(),settings:backupSettings(),history:await getHistory()};}
function safeBackupTree(x,depth=0){
    if(depth>24)throw Error("备份嵌套层级过深");
    if(x===null||typeof x==="boolean")return;
    if(typeof x==="number"){if(!Number.isFinite(x))throw Error("无效数字");return;}
    if(typeof x==="string"){if(x.length>2000000)throw Error("字段过长");return;}
    if(Array.isArray(x)){if(x.length>10000)throw Error("数组过长");for(const v of x)safeBackupTree(v,depth+1);return;}
    if(typeof x!=="object")throw Error("非法字段");
    for(const [k,v] of Object.entries(x)){if(["__proto__","constructor","prototype"].includes(k))throw Error("非法字段名");safeBackupTree(v,depth+1);}
}
function validateBackup(raw){
    safeBackupTree(raw);
    if(raw?.format!=="CalcLab-backup"||raw.schemaVersion!==1||!raw.settings||Array.isArray(raw.settings)||typeof raw.settings!=="object"||!Array.isArray(raw.history)||raw.history.length>MAX_HISTORY)throw Error("不支持的备份格式或版本");
    const out={};for(const k of BACKUP_KEYS){if(!Object.hasOwn(raw.settings,k)&&!OPTIONAL_BACKUP_KEYS.has(k))throw Error("备份缺少数据项："+k);const v=Object.hasOwn(raw.settings,k)?raw.settings[k]:null;if(v!==null&&typeof v!=="string")throw Error("设置格式错误："+k);out[k]=v;}
    const read=k=>out[k]===null?null:JSON.parse(out[k]);
    const arrayCheck=(k,max,fn)=>{const a=read(k);if(a===null&&out[k]===null)return;if(!Array.isArray(a)||a.length>max||!a.every(fn))throw Error("数据格式错误："+k);};
    const idok=x=>typeof x==="string"&&x.length>0&&x.length<=150;
    const scalar=x=>x===null||["string","number","boolean"].includes(typeof x);
    const vals=(x,n)=>x&&idok(x.id)&&Array.isArray(x.values)&&x.values.length>=n&&x.values.length<=20&&x.values.every(scalar);
    arrayCheck("calclab-countdowns",100,x=>vals(x,4)&&typeof x.values[0]==="string"&&typeof x.values[1]==="string"&&typeof x.values[2]==="string"&&(x.pinned===undefined||typeof x.pinned==="boolean"));
    arrayCheck("calclab-life-profiles",1000,x=>vals(x,3)&&typeof x.values[0]==="string"&&Number.isFinite(Number(x.values[1]))&&typeof x.values[2]==="string");
    arrayCheck("calclab-formula-library",FORMULA_LIMIT,x=>{if(!x||!idok(x.id))return false;validateFormulaTemplate(x);return true;});
    for(const [key,validate] of [[SAVED_VARIABLES_KEY,validateSavedVariable],[BATCH_TEMPLATES_KEY,validateBatchTemplate]]){if(out[key]!==null&&new Blob([out[key]]).size>1024*1024)throw Error("复用数据超过1 MB");const seen=new Set();arrayCheck(key,REUSE_LIMIT,x=>{const v=validate(x);if(seen.has(v.id))return false;seen.add(v.id);return true;});}
    const legacy=read("calclab-life-profile");if(legacy!==null&&(!legacy||!Array.isArray(legacy.values)||legacy.values.length<2||!legacy.values.every(scalar)))throw Error("旧版人生档案格式错误");
    const prefs=read("calclab-tool-prefs");if(prefs!==null&&(!prefs||typeof prefs!=="object"||Array.isArray(prefs)||!["favorites","recent","chronological"].every(k=>prefs[k]===undefined||Array.isArray(prefs[k])&&prefs[k].every(idok))||prefs.manualRecent!==undefined&&typeof prefs.manualRecent!=="boolean"))throw Error("工具偏好格式错误");
    for(const [k,min,max] of [["calclab-decimals",0,12],["calclab-history-size",75,150]])if(out[k]!==null&&(!/^\d+$/.test(out[k])||Number(out[k])<min||Number(out[k])>max))throw Error("显示设置无效");
    if(out["calclab-grouping"]!==null&&!["true","false"].includes(out["calclab-grouping"]))throw Error("千分位设置无效");
    if(out["calclab-angle-mode"]!==null&&!["deg","rad"].includes(out["calclab-angle-mode"]))throw Error("角度设置无效");
    if(out["calclab-memory"]!==null&&!Number.isFinite(Number(out["calclab-memory"])))throw Error("计算内存无效");
    if(out["calclab-last-answer"]!==null&&out["calclab-last-answer"]!==""&&!Number.isFinite(Number(out["calclab-last-answer"])))throw Error("上一结果无效");
    const seen=new Set(),history=raw.history.map(i=>{
        if(!i||typeof i!=="object"||!Number.isSafeInteger(i.id)||i.id<1||seen.has(i.id)||typeof i.expression!=="string"||i.expression.length>20000||typeof i.result!=="string"||i.result.length>20000||!Number.isFinite(i.createdAt)||i.createdAt<0||i.createdAt>8640000000000000||!["basic","extra","metric"].includes(i.type)||i.rawResult!==undefined&&!Number.isFinite(i.rawResult)||i.note!==undefined&&(typeof i.note!=="string"||i.note.length>500)||i.favorite!==undefined&&typeof i.favorite!=="boolean")throw Error("历史记录格式无效");
        seen.add(i.id);
        if(i.metadata!==undefined&&(!i.metadata||typeof i.metadata!=="object"||Array.isArray(i.metadata)))throw Error("历史元数据无效");
        if(i.metadata?.tokens!==undefined&&(!Array.isArray(i.metadata.tokens)||i.metadata.tokens.length>2000||!i.metadata.tokens.every(t=>t&&typeof t.type==="string"&&typeof t.display==="string"&&typeof t.eval==="string")))throw Error("历史表达式无效");
        if(i.metadata?.key==="formulaLibrary"){validateFormulaTemplate(i.metadata.template);if(!Array.isArray(i.metadata.values)||!i.metadata.values.every(scalar)||!Array.isArray(i.metadata.outputs)||!i.metadata.outputs.every(o=>o&&typeof o.name==="string"&&Number.isFinite(o.value)&&typeof o.unit==="string"))throw Error("公式历史无效");}
        if(i.type==="extra"&&i.metadata?.key!=="formulaLibrary"&&i.metadata?.values!==undefined&&(!Array.isArray(i.metadata.values)||!i.metadata.values.every(scalar)))throw Error("工具历史无效");
        if(i.metadata?.key==="batch"&&i.metadata.values?.[3]==="formula"){
            const v=i.metadata.values;if(v.length!==8||!v.every(x=>typeof x==="string")||v[0].length>BATCH_MAX_TEXT||v[6].length>24000||v[7].length>8192)throw Error("批量公式历史格式无效");
            const f=batchFormulaSnapshot(v[6]),table=parseBatchTable(v[0],v[1],v[2]),map=f?batchFormulaMap(v[7],f,table):[];if(!f||map.some(x=>!x)||JSON.stringify(map)!==v[7])throw Error("批量公式历史映射无效");
        }
        return i;
    });
    return {settings:out,history};
}
function writeBackupSettings(values){
    for(const k of BACKUP_KEYS){const v=values[k];if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);}
}
/* V0.18.0 — one local recovery point, stored separately from the live history.
   A pending point survives a page/app interruption; it is never silently applied. */
const SAFETY_DB="calclab-safety",SAFETY_STORE="recovery",SAFETY_KEY="latest",LAST_EXPORT_KEY="calclab-last-export";
let safetyDbPromise=null,safetyBusy=false;
function openSafetyDb(){
    if(safetyDbPromise)return safetyDbPromise;
    const p=new Promise((resolve,reject)=>{
        const req=indexedDB.open(SAFETY_DB,1);
        req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(SAFETY_STORE))req.result.createObjectStore(SAFETY_STORE,{keyPath:"key"});};
        req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();if(safetyDbPromise===p)safetyDbPromise=null;};resolve(db);};req.onerror=()=>reject(req.error||Error("恢复点存储不可用"));
    });safetyDbPromise=p;p.catch(()=>{if(safetyDbPromise===p)safetyDbPromise=null;});return p;
}
async function recoveryTransaction(mode,work){
    const db=await openSafetyDb();return new Promise((resolve,reject)=>{
        const tx=db.transaction(SAFETY_STORE,mode),store=tx.objectStore(SAFETY_STORE);let result,reason;
        tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(reason||tx.error||Error("恢复点存储操作中断"));
        const abort=e=>{reason=e;try{tx.abort();}catch{}};
        const req=store.get(SAFETY_KEY);req.onsuccess=()=>{try{result=work(store,req.result||null);}catch(e){abort(e);}};
    });
}
function readRecoveryPoint(){return recoveryTransaction("readonly",(_,point)=>point);}
async function createRecoveryPoint(operation,backup){
    validateBackup(backup);
    const point={key:SAFETY_KEY,id:globalThis.crypto?.randomUUID?.()||Date.now()+"-"+Math.random(),operation,createdAt:Date.now(),state:"pending",backup};
    return recoveryTransaction("readwrite",(store,old)=>{if(old?.state==="pending")throw Error("上次操作未结束，请在设置 → 数据管理中先恢复或删除恢复点");store.put(point);return point;});
}
function setRecoveryState(id,state){
    return recoveryTransaction("readwrite",(store,point)=>{if(!point||point.id!==id)throw Error("恢复点已在其他页面变更");const next={...point,state};store.put(next);return next;});
}
function deleteRecoveryPoint(id){
    return recoveryTransaction("readwrite",(store,point)=>{if(!point||point.id!==id)throw Error("恢复点已在其他页面变更");store.delete(SAFETY_KEY);});
}
async function protectedDataChange(operation,work,{point=null}={}){
    if(safetyBusy)throw Error("已有数据操作在进行，请稍后重试");
    safetyBusy=true;let checkpoint;
    try{
        if(point){validateBackup(point.backup);checkpoint=await setRecoveryState(point.id,"pending");}
        else checkpoint=await createRecoveryPoint(operation,await makeBackup());
        let result;
        try{result=await work();}catch(e){if(!e?.recoveryPending){try{await setRecoveryState(checkpoint.id,"ready");}catch{}}throw e;}
        // If finalizing the marker fails, the persisted pending point is still usable.
        try{await setRecoveryState(checkpoint.id,"ready");}catch{throw Error("数据操作已完成，但恢复点状态未能更新；请到数据管理核对");}
        return result;
    }finally{safetyBusy=false;}
}
function compactBackupFile(b){
    validateBackup(b);const json=JSON.stringify(b),size=new Blob([json]).size;
    if(size>BACKUP_MAX)throw Error("完整备份超过8 MB恢复上限；请先导出历史 CSV，再通过带恢复点的删除操作整理数据");
    return {json,size};
}
function byteText(n){return n<1024?n+" B":n<1024*1024?(n/1024).toFixed(1)+" KB":(n/1024/1024).toFixed(2)+" MB";}
function backupDate(ts){const d=new Date(ts);return Number.isFinite(+d)?d.toLocaleString("zh-CN",{hour12:false}):"未知时间";}
async function restoreBackupData(raw,options={}){
    const data=validateBackup(raw);
    let committedRestore=false;try{await protectedDataChange("覆盖恢复",async()=>{
        const previous=backupSettings();
        try{writeBackupSettings(data.settings);await historyTransaction(store=>{store.clear();for(const item of data.history)store.add(item);});committedRestore=true;}
        catch(e){try{writeBackupSettings(previous);}catch{const err=Error("设置回滚未完成，请使用本地恢复点恢复");err.recoveryPending=true;throw err;}throw e;}
    },options);}finally{if(committedRestore){
    displayPrefs={decimals:clampPref(settings.getItem("calclab-decimals"),0,12,12),historySize:clampPref(settings.getItem("calclab-history-size"),75,150,100),grouping:settings.getItem("calclab-grouping")!=="false"};
    angleMode=settings.getItem("calclab-angle-mode")||"deg";angleBtn.textContent=angleMode==="deg"?"Deg":"Rad";memoryValue=Number(settings.getItem("calclab-memory")||"0");lastAnswer=settings.getItem("calclab-last-answer")||"";
    applyDisplayPrefs();renderExpression();updateLiveResult();await refreshHistory().catch(()=>showTransient("数据已恢复，历史显示待刷新"));
    }}
}

const dataManagerDialog=document.getElementById("dataManagerDialog"),backupFile=document.getElementById("backupFile"),backupStatus=document.getElementById("backupStatus"),backupPreview=document.getElementById("backupPreview"),restoreBackupBtn=document.getElementById("restoreBackup"),recoveryPanel=document.getElementById("recoveryPanel");
let pendingBackup=null,backupReadId=0,dataSummaryId=0,dataManagerBusy=false;
function backupCounts(b){
    const count=k=>{try{const v=b.settings[k];return v===null?0:JSON.parse(v).length||0;}catch{return 0;}};
    return [ ["历史记录",b.history.length],["收藏历史",b.history.filter(i=>i.favorite===true).length],["公式模板",b.settings["calclab-formula-library"]===null?1:count("calclab-formula-library")],["常用变量",count(SAVED_VARIABLES_KEY)],["批量模板",count(BATCH_TEMPLATES_KEY)],["倒计时",count("calclab-countdowns")],["人生档案",count("calclab-life-profiles")||Number(b.settings["calclab-life-profile"]!==null)] ];
}
function paintBackupCounts(root,b){root.replaceChildren();for(const [label,n] of backupCounts(b)){const row=uiEl("div","data-stat");row.append(uiEl("span","",label),uiEl("strong","",String(n)));root.append(row);}}
function paintBackupComparison(root,current,target,raw){
    root.replaceChildren(uiEl("h3","","恢复预览"),uiEl("p","backup-source","备份 "+String(raw.appVersion||"未知版本")+" · "+backupDate(raw.exportedAt)));
    const table=uiEl("div","backup-comparison"),head=uiEl("div","backup-comparison-row backup-comparison-head");head.append(uiEl("span","","数据项"),uiEl("span","","当前"),uiEl("span","","恢复后"));table.append(head);
    const before=backupCounts(current),after=backupCounts(target);after.forEach(([label,n],i)=>{const row=uiEl("div","backup-comparison-row"),value=uiEl("strong",n<before[i][1]?"backup-decrease":"",String(n));row.append(uiEl("span","",label),uiEl("span","",String(before[i][1])),value);table.append(row);});root.append(table);
    if([...OPTIONAL_BACKUP_KEYS].some(k=>!Object.hasOwn(raw.settings,k)))root.append(uiEl("p","backup-warning","旧版备份缺少常用变量或批量模板：缺失项会清空。"));
    root.append(uiEl("p","data-note","确认后先创建本地恢复点，再覆盖历史与设置。"));
}
function renderRecoveryPoint(point,error=""){
    recoveryPanel.replaceChildren(uiEl("h3","","本地恢复点"));
    if(error){recoveryPanel.append(uiEl("p","backup-warning",error));return;}
    if(!point){recoveryPanel.append(uiEl("p","data-note","暂无恢复点。覆盖恢复或确认删除历史前自动创建，可保留最近一次操作前的数据。"));return;}
    const label=uiEl("div","recovery-point-label",point.operation+"前 · "+backupDate(point.createdAt));recoveryPanel.append(label,uiEl("p",point.state==="pending"?"backup-warning":"data-note",point.state==="pending"?"上次数据操作可能中断。可先导出当前数据，再恢复此点或删除恢复点。":"包含 "+point.backup.history.length+" 条历史及当时的全部配置。"));
    const bar=uiEl("div","recovery-actions");
    bar.append(uiButton("导出","data-action",()=>{try{const {json}=compactBackupFile(point.backup);downloadLocalFile("CalcLab-recovery-"+todayISO()+".json",json,"application/json");backupStatus.textContent="已发起恢复点导出，请确认文件已保存";}catch(e){backupStatus.textContent=e.message;}}, "导出恢复点"),uiButton("恢复","data-action",async()=>{
        if(dataManagerBusy||!confirm("确认恢复这个本地恢复点？它将覆盖当前数据；建议先导出当前完整备份。恢复点不会被覆盖。"))return;
        await runDataOperation(async()=>{const current=await readRecoveryPoint();if(!current||current.id!==point.id)throw Error("恢复点已变更，请重新打开数据管理");await restoreBackupData(current.backup,{point:current});clearBackupPreview();backupStatus.textContent="已恢复本地恢复点";});
    },"恢复本地恢复点"),uiButton("删除","data-action danger",async()=>{
        if(dataManagerBusy||!confirm("确认删除本地恢复点？已导出的 JSON 文件不受影响。"))return;
        await runDataOperation(async()=>{await deleteRecoveryPoint(point.id);backupStatus.textContent="已删除恢复点";});
    },"删除恢复点"));recoveryPanel.append(bar);
}
function clearBackupPreview(){pendingBackup=null;backupPreview.hidden=true;restoreBackupBtn.hidden=true;}
function setDataBusy(busy){dataManagerBusy=busy;dataManagerDialog.dataset.busy=String(busy);for(const id of ["closeDataManager","chooseBackup","exportBackup","restoreBackup","persistStorage"])document.getElementById(id).disabled=busy;recoveryPanel.querySelectorAll("button").forEach(b=>b.disabled=busy);}
async function runDataOperation(work){if(dataManagerBusy)return;setDataBusy(true);try{await work();}catch(e){backupStatus.textContent="操作失败："+(e?.message||"请重试");}finally{await refreshDataSummary();setDataBusy(false);}}
async function refreshDataSummary(){
    const id=++dataSummaryId,active=()=>id===dataSummaryId&&dataManagerDialog.open;
    try{const b=await makeBackup();if(!active())return;paintBackupCounts(document.getElementById("dataSummary"),b);const size=new Blob([JSON.stringify(b)]).size;document.getElementById("backupSizeInfo").textContent="完整备份约 "+byteText(size)+(size>BACKUP_MAX?" · 超过8 MB 文件恢复上限":" / 8 MB");document.getElementById("lastBackupInfo").textContent="上次发起备份导出："+(settings.getItem(LAST_EXPORT_KEY)?backupDate(Number(settings.getItem(LAST_EXPORT_KEY))):"暂无");}catch{if(active())backupStatus.textContent="本地数据读取失败";}
    try{const point=await readRecoveryPoint();if(active())renderRecoveryPoint(point);}catch{if(active())renderRecoveryPoint(null,"恢复点存储不可用；为防止数据丢失，覆盖恢复及确认删除历史会被拦截。");}
    if(!active())return;
    let protectedStorage=null,estimate=null;try{protectedStorage=await navigator.storage?.persisted?.()??null;}catch{}try{estimate=await navigator.storage?.estimate?.()??null;}catch{}if(!active())return;
    document.getElementById("storageUsageInfo").textContent=Number.isFinite(estimate?.usage)?"站点存储占用约 "+byteText(estimate.usage):"浏览器未提供存储占用";
    document.getElementById("storageProtectionInfo").textContent=protectedStorage===true?"浏览器持久存储已获准":protectedStorage===false?"未获准持久存储，系统可能清理站点数据":"浏览器未提供持久存储状态";
    const persist=document.getElementById("persistStorage");persist.hidden=protectedStorage===true||typeof navigator.storage?.persist!=="function";persist.disabled=dataManagerBusy;
}
document.getElementById("openDataManager").onclick=()=>{settingsMenu.close();clearBackupPreview();backupStatus.textContent="";dataManagerDialog.showModal();focusPanel(dataManagerDialog);refreshDataSummary();};
document.getElementById("closeDataManager").onclick=()=>{if(!dataManagerBusy)dataManagerDialog.close();};
dataManagerDialog.addEventListener("cancel",e=>{if(dataManagerBusy)e.preventDefault();});
dataManagerDialog.addEventListener("close",()=>{backupReadId++;dataSummaryId++;clearBackupPreview();backupFile.value="";});
document.getElementById("persistStorage").onclick=async()=>{await runDataOperation(async()=>{const granted=await navigator.storage.persist();backupStatus.textContent=granted?"浏览器已授予持久存储；仍建议定期导出备份":"浏览器未授予持久存储，请定期导出本地备份";});};
document.getElementById("exportBackup").onclick=()=>runDataOperation(async()=>{const {json}=compactBackupFile(await makeBackup());downloadLocalFile("CalcLab-backup-"+todayISO()+".json",json,"application/json");settings.setItem(LAST_EXPORT_KEY,String(Date.now()));backupStatus.textContent="已发起完整备份导出，请在文件中确认保存";});
document.getElementById("chooseBackup").onclick=()=>{backupFile.value="";backupFile.click();};
backupFile.onchange=async()=>{const file=backupFile.files[0];if(!file||dataManagerBusy)return;const id=++backupReadId;clearBackupPreview();try{
    if(file.size>BACKUP_MAX)throw Error("备份文件超过8 MB");const raw=JSON.parse(await file.text());if(id!==backupReadId||!dataManagerDialog.open)return;
    const valid=validateBackup(raw),current=await makeBackup();if(id!==backupReadId||!dataManagerDialog.open)return;
    pendingBackup=raw;paintBackupComparison(backupPreview,current,valid,raw);backupPreview.hidden=false;restoreBackupBtn.hidden=false;backupStatus.textContent="格式校验通过。请核对当前与恢复后的数据数量。";
}catch(e){if(id===backupReadId)backupStatus.textContent="无法恢复："+e.message;}};
restoreBackupBtn.onclick=async()=>{if(!pendingBackup||dataManagerBusy)return;if(!confirm("确认覆盖本机全部 CalcLab 数据？操作前会先建立本地恢复点；仍建议导出当前备份。"))return;
    const data=pendingBackup;await runDataOperation(async()=>{await restoreBackupData(data);clearBackupPreview();backupStatus.textContent="恢复成功，已保留操作前的本地恢复点";});
};

/* V0.14.3: compact history, with a non-destructive full-record preview. */
const historyHoverDetail=document.getElementById("historyHoverDetail"),historyDetailDialog=document.getElementById("historyDetailDialog");
let historyHoldSuppressUntil=0,historyDetailItem=null,historyHold=null;
function hideHistoryHover(){historyHoverDetail.hidden=true;}
function historyDetailContent(root,item){
    root.replaceChildren();
    for(const [label,value] of [["公式",historyExpression(item)],["结果",historyResult(item)],...(item.note?[["备注",item.note]]:[])]){
        const block=uiEl("div","history-detail-field");block.append(uiEl("div","history-detail-label",label),uiEl("div","history-detail-value",String(value)));root.append(block);
    }
}
function showHistoryHover(row,item){
    if(!historyDialog.open||historySelecting||historyDetailDialog.open||!row.isConnected)return;
    const clipped=[...row.querySelectorAll(".history-expression,.history-result,.history-note")].some(el=>el.scrollWidth>el.clientWidth+1);
    if(!clipped&&!item.note)return;
    historyDetailContent(historyHoverDetail,item);historyHoverDetail.hidden=false;
    const host=historyDialog.getBoundingClientRect(),r=row.getBoundingClientRect(),height=historyHoverDetail.offsetHeight;
    historyHoverDetail.style.top=Math.max(8,Math.min(host.height-height-10,r.bottom-host.top+6))+"px";
}
function openHistoryDetail(item){
    hideHistoryHover();historyDetailItem=item;historySearch.blur();
    document.getElementById("historyDetailTime").textContent=dateGroup(item.createdAt)+" "+timeText(item.createdAt)+" · "+historyCategoryNames[classifyHistory(item)];
    historyDetailContent(document.getElementById("historyDetailBody"),item);
    if(!historyDetailDialog.open){historyDetailDialog.showModal();focusPanel(historyDetailDialog);}
}
function stopHistoryHold(){if(historyHold){clearTimeout(historyHold.timer);historyHold=null;}}
function bindHistoryPreview(row,item){
    row.tabIndex=0;row.setAttribute("aria-label",historyExpression(item)+" = "+historyResult(item)+"，按空格查看完整记录");
    row.addEventListener("pointerenter",e=>{if(e.pointerType==="mouse")showHistoryHover(row,item);});
    row.addEventListener("pointerleave",hideHistoryHover);
    row.addEventListener("pointerdown",e=>{
        if(e.target.closest("button,input")||!e.isPrimary||e.pointerType==="mouse")return;
        stopHistoryHold();const hold={id:e.pointerId,x:e.clientX,y:e.clientY,timer:0};historyHold=hold;
        hold.timer=setTimeout(()=>{if(historyHold!==hold||!row.isConnected||!historyDialog.open)return;historyHold=null;historyHoldSuppressUntil=Date.now()+700;openHistoryDetail(item);},480);
    });
    row.addEventListener("pointermove",e=>{if(historyHold?.id===e.pointerId&&Math.hypot(e.clientX-historyHold.x,e.clientY-historyHold.y)>9)stopHistoryHold();});
    row.addEventListener("contextmenu",e=>{if(e.target.closest("button,input"))return;e.preventDefault();stopHistoryHold();historyHoldSuppressUntil=Date.now()+700;openHistoryDetail(item);});
    row.addEventListener("keydown",e=>{if(e.target===row&&(e.key===" "||e.key==="Enter")){e.preventDefault();if(e.key===" ")openHistoryDetail(item);else restoreHistory(item);}});
}
for(const type of ["pointerup","pointercancel"])document.addEventListener(type,stopHistoryHold,true);
document.getElementById("fullHistory").addEventListener("scroll",()=>{hideHistoryHover();stopHistoryHold();},{passive:true});
document.addEventListener("pointerdown",()=>{historyHoldSuppressUntil=0;},true);
document.getElementById("closeHistoryDetail").onclick=()=>historyDetailDialog.close();
document.getElementById("reuseHistoryDetail").onclick=()=>{const item=historyDetailItem;historyDetailDialog.close();if(item)restoreHistory(item);};
historyDialog.addEventListener("close",()=>{hideHistoryHover();stopHistoryHold();if(historyDetailDialog.open)historyDetailDialog.close();});

