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
let replaceSelectedOnNumber = true;

const calculatorPage = document.getElementById("calculatorPage");
const toolsPage = document.getElementById("toolsPage");
const customPage = document.getElementById("customPage");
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
const fullHistoryEl = document.getElementById("fullHistory");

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
function evalExpression() { return expressionTokens.map(t => t.eval).join(""); }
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
    renderExpression();
}

function setTokens(tokens) {
    committed=false;
    expressionTokens = cloneTokens(tokens);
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
    catch (e) { if (["无法除以 0", "括号不匹配", "结果超出范围"].includes(e.message)) errorEl.textContent = e.message; }
}

function insertNumber(char) {
    if(committed){expressionTokens=[];selectedTokenIndex=-1;committed=false;}
    if (!expressionTokens.length) {
        const d = char === "." ? "0." : char;
        expressionTokens.push(makeToken("number", d, d)); selectedTokenIndex = 0; replaceSelectedOnNumber = false;
    } else {
        const token = selectedToken();
        if (token?.type === "number") {
            if (replaceSelectedOnNumber || token.atomic || !/^-?[\d,.]+$/.test(token.display)) {
                const d = char === "." ? "0." : char;
                expressionTokens[selectedTokenIndex] = makeToken("number", d, d); replaceSelectedOnNumber = false;
            } else {
                const plain = token.display.replaceAll(",", "");
                if (char === "." && plain.includes(".")) return;
                token.eval = plain + char; token.display = token.eval;
            }
        } else {
            const d = char === "." ? "0." : char;
            expressionTokens.splice(selectedTokenIndex + 1, 0, makeToken("number", d, d)); selectedTokenIndex++; replaceSelectedOnNumber = false;
        }
    }
    renderExpression(); updateLiveResult();
}

function insertOperator(display) {
    if(committed){setTokens([makeToken("number",lastAnswer,String(lastAnswer).replaceAll(",",""))]);}
    const ev = display === "×" ? "*" : display === "÷" ? "/" : display === "−" || display === "-" ? "-" : display;
    const shown = ev === "*" ? "×" : ev === "/" ? "÷" : ev === "-" ? "−" : ev;
    const token = makeToken("operator", shown, ev, {atomic: true});
    if (!expressionTokens.length) {
        if (ev === "-") { expressionTokens.push(token); selectedTokenIndex = 0; }
    } else if (selectedToken()?.type === "operator" || selectedToken()?.type === "rootop") expressionTokens[selectedTokenIndex] = token;
    else { expressionTokens.splice(selectedTokenIndex + 1, 0, token); selectedTokenIndex++; }
    replaceSelectedOnNumber = true; renderExpression(); updateLiveResult();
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
    committed=false;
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
    const t = selectedToken();
    if (t?.type === "number") { const v = Number(t.eval); if (Number.isFinite(v)) return {value: v, display: t.display, index: selectedTokenIndex}; }
    const v = evaluateExpression(evalExpression());
    return {value: v ?? 0, display: displayExpression() || "0", index: -1};
}

function replaceScience(display, value, index) {
    const t = makeToken("number", display, String(roundSafe(value)), {atomic: true, scientific: true});
    if (index >= 0) { expressionTokens[index] = t; selectedTokenIndex = index; }
    else { expressionTokens = [t]; selectedTokenIndex = 0; }
    replaceSelectedOnNumber = true; renderExpression(); updateLiveResult();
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

        const {value, display, index} = numericContext();
        let out, shown;
        if (action === "pow2") { if (secondMode) { out = Math.sqrt(value); shown = `√(${display})`; } else { out = value ** 2; shown = `${display}²`; } }
        else if (action === "pow3") { if (secondMode) { out = Math.cbrt(value); shown = `∛(${display})`; } else { out = value ** 3; shown = `${display}³`; } }
        else if (action === "exp") { if (secondMode) { out = Math.log(value); shown = `ln(${display})`; } else { out = Math.exp(value); shown = `e^(${display})`; } }
        else if (action === "pow10") { if (secondMode) { out = Math.log10(value); shown = `log₁₀(${display})`; } else { out = 10 ** value; shown = `10^(${display})`; } }
        else if (action === "reciprocal") { out = 1 / value; shown = `1/(${display})`; }
        else if (action === "sqrt") { out = Math.sqrt(value); shown = `√(${display})`; }
        else if (action === "cbrt") { out = Math.cbrt(value); shown = `∛(${display})`; }
        else if (action === "ln") { out = Math.log(value); shown = `ln(${display})`; }
        else if (action === "log10") { out = Math.log10(value); shown = `log₁₀(${display})`; }
        else if (action === "log2") { out = Math.log2(value); shown = `log₂(${display})`; }
        else if (action === "factorial") { out = factorial(value); shown = `${display}!`; }
        else if (action === "sin") { if (secondMode) { out = fromRad(Math.asin(value)); shown = `sin⁻¹(${display})`; } else { out = Math.sin(toRad(value)); shown = `sin(${display}${angleMode === "deg" ? "°" : ""})`; } }
        else if (action === "cos") { if (secondMode) { out = fromRad(Math.acos(value)); shown = `cos⁻¹(${display})`; } else { out = Math.cos(toRad(value)); shown = `cos(${display}${angleMode === "deg" ? "°" : ""})`; } }
        else if (action === "tan") { if (secondMode) { out = fromRad(Math.atan(value)); shown = `tan⁻¹(${display})`; } else { out = Math.tan(toRad(value)); shown = `tan(${display}${angleMode === "deg" ? "°" : ""})`; } }
        else if (action === "sinh") { out = Math.sinh(value); shown = `sinh(${display})`; }
        else if (action === "cosh") { out = Math.cosh(value); shown = `cosh(${display})`; }
        else if (action === "tanh") { out = Math.tanh(value); shown = `tanh(${display})`; }
        else return;
        if (!Number.isFinite(out)) throw new Error("当前输入无法计算");
        replaceScience(shown, out, index);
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
    if(item.type==="metric"&&item.metadata?.mode){if(historyDialog.open)historyDialog.close();showPage("tools");document.querySelector('[data-tool-category="metric"]').click();metricCard.hidden=false;metricCurrent.value=item.metadata.a;metricPrevious.value=item.metadata.b;metricUnitType.value=item.metadata.type;document.querySelector(`[data-compare-mode="${item.metadata.mode}"]`).click();return;}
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
    document.getElementById("scienceMenuLabel").textContent = open ? "基础计算器" : "科学计算器";
    document.getElementById("openFunctionMenu").classList.toggle("science-active",open);
}

function showPage(page) {
    calculatorPage.hidden = page !== "calculator";
    toolsPage.hidden = page !== "tools";
    customPage.hidden = page !== "custom";
    document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.page === page));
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
    else if (action === "science") { functionMenu.close(); setScience(!sciencePanel.classList.contains("open")); }
    else if (action === "copy") { try { await navigator.clipboard.writeText(resultEl.textContent); showTransient("已复制结果"); } catch { showTransient("当前环境无法复制"); } }
    else if (action === "equals") await commitCalculation();
}));

resultEl.addEventListener("click", async () => { try { await navigator.clipboard.writeText(resultEl.textContent); showTransient("已复制结果"); } catch { showTransient("当前环境无法复制"); } });
document.getElementById("openHistoryBtn").addEventListener("click", () => historyDialog.showModal());

document.getElementById("closeHistoryBtn").addEventListener("click", () => historyDialog.close());
document.getElementById("clearHistoryBtn").addEventListener("click", () => confirmDialog.showModal());
document.getElementById("cancelClearBtn").addEventListener("click", () => confirmDialog.close());
document.getElementById("confirmClearBtn").addEventListener("click", async () => { await clearHistory(); confirmDialog.close(); });
document.querySelectorAll(".nav-item").forEach(b => b.addEventListener("click", () => showPage(b.dataset.page)));
document.querySelectorAll(".back-to-calc").forEach(b => b.addEventListener("click", () => showPage("calculator")));

document.addEventListener("keydown", async e => {
    if (calculatorPage.hidden || e.metaKey || e.ctrlKey || e.altKey || historyDialog.open || confirmDialog.open || document.getElementById("functionMenu").open || document.getElementById("extraDialog").open || ["INPUT","SELECT","TEXTAREA"].includes(document.activeElement?.tagName)) return;
    if (/^[0-9.]$/.test(e.key)) { e.preventDefault(); insertValue(e.key); }
    else if (["+","-","*","/","^"] .includes(e.key)) { e.preventDefault(); insertValue(e.key); }
    else if (e.key === "%") { e.preventDefault(); insertValue("%"); }
    else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); backspace(); }
    else if (e.key === "Enter" || e.key === "=") { e.preventDefault(); await commitCalculation(); }
});

// tools
const toolTabs = document.querySelectorAll("[data-tool-category]");
const toolPanels = document.querySelectorAll("[data-tool-panel]");
toolTabs.forEach(tab => tab.addEventListener("click", () => {
    toolTabs.forEach(x => x.classList.toggle("active", x === tab));
    toolPanels.forEach(p => p.hidden = p.dataset.toolPanel !== tab.dataset.toolCategory);
}));

let compareMode = "mom";
const metricCard = document.getElementById("metricCompareCard");
const metricCurrent = document.getElementById("metricCurrent");
const metricPrevious = document.getElementById("metricPrevious");
const metricUnitType = document.getElementById("metricUnitType");
function compareText() { return compareMode === "mom" ? "环比" : compareMode === "yoy" ? "同比" : "对比"; }
function signed(v) { return `${v > 0 ? "+" : ""}${v.toFixed(2)}`; }
function calculateMetric() {
    const a = Number(metricCurrent.value), b = Number(metricPrevious.value), type = metricUnitType.value;
    if (!metricCurrent.value.trim() || !metricPrevious.value.trim() || !Number.isFinite(a) || !Number.isFinite(b)) { for(const id of ["metricAbs","metricRel","metricSummary"])document.getElementById(id).textContent="—";return null;}
    const abs = a - b, rel = b === 0 ? null : abs / b * 100;
    const absText = type === "percent" ? `${signed(abs)}pp` : type === "currency" ? `${abs >= 0 ? "+" : "-"}¥${Math.abs(abs).toLocaleString("zh-CN", {maximumFractionDigits:2})}` : `${abs > 0 ? "+" : ""}${abs.toLocaleString("zh-CN", {maximumFractionDigits:6})}`;
    const relText = rel === null ? "无法计算" : `${signed(rel)}%`;
    document.getElementById("metricAbs").textContent = absText; document.getElementById("metricRel").textContent = relText;
    const dir = abs > 0 ? "提升" : abs < 0 ? "下降" : "持平";
    const summary = abs === 0 ? `${compareText()}持平` : rel === null ? `${compareText()}${dir} ${absText.replace(/^[+-]/,"")}；对比期为0` : `${compareText()}${dir} ${absText.replace(/^[+-]/,"")}，相对${rel>=0?"提升":"下降"} ${Math.abs(rel).toFixed(2)}%`;
    document.getElementById("metricSummary").textContent = summary;
    return {a,b,type,abs,rel,absText,relText,summary};
}
document.getElementById("openMetricCompare").addEventListener("click", () => { metricCard.hidden = false; calculateMetric(); });
document.getElementById("closeMetricCompare").addEventListener("click", () => metricCard.hidden = true);
document.querySelectorAll("[data-compare-mode]").forEach(b => b.addEventListener("click", () => {
    compareMode = b.dataset.compareMode; document.querySelectorAll("[data-compare-mode]").forEach(x => x.classList.toggle("active", x === b));
    document.getElementById("metricTitle").textContent = compareMode === "mom" ? "环比计算" : compareMode === "yoy" ? "同比计算" : "普通对比";
    document.getElementById("currentLabel").textContent = compareMode === "normal" ? "当前值" : "本期";
    document.getElementById("previousLabel").textContent = compareMode === "yoy" ? "同期" : compareMode === "mom" ? "上期" : "对比值";
    calculateMetric();
}));
[metricCurrent, metricPrevious, metricUnitType].forEach(el => { el.addEventListener("input", calculateMetric); el.addEventListener("change", calculateMetric); });
document.getElementById("copyMetricSummary").addEventListener("click", async () => { const r = calculateMetric(); if (!r) return; try { await navigator.clipboard.writeText(r.summary); } catch {} });
document.getElementById("saveMetricHistory").addEventListener("click", async () => { const r = calculateMetric(); if (!r) return; const suffix = r.type === "percent" ? "%" : r.type === "currency" ? "元" : ""; await addHistory({expression: `${compareText()}：${r.a}${suffix} vs ${r.b}${suffix}`, result: `${r.absText} / ${r.relText}`, createdAt: Date.now(), type: "metric",metadata:{mode:compareMode,a:r.a,b:r.b,type:r.type}}); showTransient("已保存到历史"); });

angleBtn.textContent = angleMode === "deg" ? "Deg" : "Rad";
setExpression("");
openDb().then(refreshHistory).catch(() => showTransient("历史存储初始化失败"));

if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).catch(()=>{}));

const extraDialog=document.getElementById("extraDialog"), extraFields=document.getElementById("extraFields"), extraResult=document.getElementById("extraResult"), extraStatus=document.getElementById("extraStatus");
const todayISO=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;};
const days=d=>Date.parse(d+"T00:00:00Z")/86400000;
const iso=n=>new Date(n*86400000).toISOString().slice(0,10);
const pct=n=>`${n.toFixed(2)}%`;
const extraConfig={
 gap:{title:"完成率 / 缺口率",hint:"缺口率 =（目标 − 实际）÷ 目标",fields:[["实际值","number","9952"],["目标值","number","10000"]],calc:([a,b])=>{if(b<=0)throw Error("目标值必须大于 0");return [["差值",formatNumber(a-b)],["完成率",pct(a/b*100)],[a>b?"超额值":"缺口值",formatNumber(Math.abs(a-b))],[a>b?"超额率":"缺口率",pct(Math.abs(a-b)/b*100)]];}},
 share:{title:"占比 / 转化率 / QC",hint:"A ÷ B，结果按百分比显示",fields:[["A（部分 / Q）","number",""],["B（整体 / C）","number",""]],calc:([a,b])=>{if(b===0)throw Error("分母不能为 0");return [["比率",pct(a/b*100)],["倍数",formatNumber(a/b)]];}},
 dateadd:{title:"日期 ± N 天",hint:"按自然日计算，正数向后、负数向前",fields:[["起始日期","date",todayISO],["加减天数","number","100"]],calc:([d,n])=>{if(!Number.isInteger(n))throw Error("请输入整数天数");const x=days(d)+n;return [["结果日期",iso(x)],["星期",new Date(x*86400000).toLocaleDateString("zh-CN",{weekday:"long",timeZone:"UTC"})]];}},
 datediff:{title:"日期间隔 / 距今",hint:"默认结束日为今天；不含起始日，按自然日相减",fields:[["起始日期","date",todayISO],["结束日期","date",todayISO]],calc:([a,b])=>{const d=days(b)-days(a);return [["日期差",`${d} 天`],[d<0?"距离起始日还有": "相隔",`${Math.abs(d)} 天`],["包含首尾两日",`${Math.abs(d)+1} 天`]];}},
 year:{title:"年度进度",hint:"按完整自然日计算进度，不含所选日期当天",fields:[["日期","date",todayISO]],calc:([d])=>{const y=Number(d.slice(0,4)),start=days(`${y}-01-01`),end=days(`${y+1}-01-01`),n=days(d)-start,len=end-start;return [["今年第几天",`${n+1} / ${len}`],["已完整过去",`${n} 天`],["今年剩余（不含当天）",`${len-n-1} 天`],["年度进度",pct(n/len*100)]];}}
};
let activeExtra=null;
function openExtra(key,values){activeExtra=key;const cfg=extraConfig[key];document.getElementById("extraTitle").textContent=cfg.title;document.getElementById("extraHint").textContent=cfg.hint;extraFields.replaceChildren();extraStatus.textContent="";cfg.fields.forEach(([name,type,initial],i)=>{const label=document.createElement("label"),inp=document.createElement("input");label.textContent=name;inp.type=type;inp.value=values?.[i]??(typeof initial==="function"?initial():initial);if(type==="number"){inp.step="any";inp.inputMode="decimal";}label.append(inp);extraFields.append(label);inp.addEventListener("input",calcExtra);});if(!extraDialog.open)extraDialog.showModal();calcExtra();}
function calcExtra(){const cfg=extraConfig[activeExtra],inputs=[...extraFields.querySelectorAll("input")];extraResult.replaceChildren();try{if(inputs.some(x=>!x.value))throw Error("请输入完整数据");const values=inputs.map(x=>x.type==="number"?Number(x.value):x.value);if(values.some(x=>typeof x==="number"&&!Number.isFinite(x)))throw Error("数值无效");const rows=cfg.calc(values);rows.forEach(([k,v])=>{const row=document.createElement("div"),label=document.createElement("span"),val=document.createElement("strong");label.textContent=k;val.textContent=v;row.append(label,val);extraResult.append(row);});return {values,rows};}catch(e){extraResult.textContent=e.message;return null;}}
document.querySelectorAll("[data-open-extra]").forEach(b=>b.addEventListener("click",()=>openExtra(b.dataset.openExtra)));
document.getElementById("extraClose").onclick=()=>extraDialog.close();
document.getElementById("extraSave").onclick=async()=>{const r=calcExtra();if(!r)return;try{await addHistory({type:"extra",expression:extraConfig[activeExtra].title+"："+r.values.join(" / "),result:r.rows.at(-1)[1],createdAt:Date.now(),metadata:{key:activeExtra,values:r.values}});extraStatus.textContent="已保存";}catch{extraStatus.textContent="历史保存失败";}};
document.getElementById("extraCopy").onclick=async()=>{const r=calcExtra();if(!r)return;try{await navigator.clipboard.writeText(r.rows.map(x=>x.join("：")).join("\n"));extraStatus.textContent="已复制";}catch{extraStatus.textContent="当前环境无法复制";}};
document.querySelectorAll(".tool-card:not(.available)").forEach(b=>{b.disabled=true;b.title="尚未实现";});

/* Measure the real standalone layout viewport; safe-area padding is handled by CSS. */
const appFrame=document.querySelector(".app-shell");
function syncAppHeight(){
    if(window.matchMedia("(max-width:767px)").matches){
        const h=appFrame.getBoundingClientRect().height;
        if(h>0)document.documentElement.style.setProperty("--measured-app-height",h+"px");
    }else document.documentElement.style.removeProperty("--measured-app-height");
}
syncAppHeight();
if("ResizeObserver" in window)new ResizeObserver(syncAppHeight).observe(appFrame);
window.addEventListener("resize",syncAppHeight,{passive:true});
window.addEventListener("pageshow",syncAppHeight);

/* Single entry point for calculator modes and all tools. */
const functionMenu=document.getElementById("functionMenu");
const functionTrigger=document.getElementById("openFunctionMenu");
function showFunctionMenu(){
    const r=functionTrigger.getBoundingClientRect();
    const w=window.innerWidth,h=window.innerHeight;
    const safeTop=parseFloat(getComputedStyle(document.querySelector(".mobile-calculator")).paddingTop)||0;
    const bottom=Math.max(8,h-r.top+6);
    const available=Math.max(145,r.top-safeTop-12);
    functionMenu.style.setProperty("--menu-right",Math.max(8,w-r.right)+"px");
    functionMenu.style.setProperty("--menu-bottom",bottom+"px");
    functionMenu.style.setProperty("--menu-height",Math.min(540,available)+"px");
    functionMenu.showModal();
    functionTrigger.setAttribute("aria-expanded","true");
}
functionTrigger.addEventListener("click",()=>{if(functionMenu.open)functionMenu.close();else showFunctionMenu();});
functionMenu.addEventListener("close",()=>functionTrigger.setAttribute("aria-expanded","false"));
functionMenu.addEventListener("click",e=>{if(e.target!==functionMenu)return;const r=functionMenu.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)functionMenu.close();});
document.getElementById("quickClearHistory").addEventListener("click",()=>confirmDialog.showModal());
document.querySelectorAll("[data-menu-extra]").forEach(b=>b.addEventListener("click",()=>{functionMenu.close();openExtra(b.dataset.menuExtra);}));
document.querySelectorAll("[data-menu-page]").forEach(b=>b.addEventListener("click",()=>{functionMenu.close();showPage(b.dataset.menuPage);}));
document.querySelectorAll("[data-menu-tool]").forEach(b=>b.addEventListener("click",()=>{const category=b.dataset.menuTool;functionMenu.close();showPage("tools");document.querySelector('[data-tool-category="'+category+'"]').click();if(category==="metric")document.getElementById("openMetricCompare").click();}));
document.getElementById("checkUpdateBtn").addEventListener("click",async()=>{functionMenu.close();try{const r=await navigator.serviceWorker?.getRegistration();if(r)await r.update();}catch{}location.reload();});
