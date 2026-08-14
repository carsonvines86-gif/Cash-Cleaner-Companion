(() => {
"use strict";

const VERSION = "PWA v1.0";
const STACK_SIZE = 100;
const CURRENCIES = {
  USD:{name:"US Dollar",symbol:"$",denoms:[100,50,20,10],minimum:10},
  EUR:{name:"Euro",symbol:"€",denoms:[100,50,20],minimum:10},
  JPY:{name:"Japanese Yen",symbol:"¥",denoms:[10000,5000,1000],minimum:1000},
  GBP:{name:"British Pound",symbol:"£",denoms:[50,20,10,5],minimum:5}
};
const CODES = Object.keys(CURRENCIES);
const KEY = "cashCleanerCompanion.pwa.v1";

const $ = (s,r=document)=>r.querySelector(s);
const $$ = (s,r=document)=>[...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"}[c]));

function blankState(){
  const currencies={};
  for(const c of CODES) currencies[c]={denoms:Object.fromEntries(CURRENCIES[c].denoms.map(d=>[d,0])),lifetime_ordered:0};
  return {version:1,currencies,customers:[],orders:[],next_order_id:1};
}
function normalizeState(raw){
  const b=blankState(), s=(raw&&typeof raw==="object")?raw:{};
  b.customers=Array.isArray(s.customers)?[...new Set(s.customers.map(x=>String(x).trim()).filter(Boolean))]:[];
  b.orders=Array.isArray(s.orders)?s.orders.filter(x=>x&&CURRENCIES[x.currency]).map(o=>({
    id:Number(o.id)||b.next_order_id++, customer:String(o.customer||"Unknown"), currency:o.currency,
    amount:Math.max(0,Number(o.amount)||0), timestamp:String(o.timestamp||""), historical:!!o.historical
  })):[];
  b.next_order_id=Math.max(Number(s.next_order_id)||1, ...b.orders.map(o=>o.id+1),1);
  for(const c of CODES){
    const src=s.currencies?.[c]||{};
    for(const d of CURRENCIES[c].denoms) b.currencies[c].denoms[d]=Math.max(0,Math.trunc(Number(src.denoms?.[d])||0));
    b.currencies[c].lifetime_ordered=Math.max(0,Math.trunc(Number(src.lifetime_ordered)||0));
  }
  return b;
}
function load(){
  try{return normalizeState(JSON.parse(localStorage.getItem(KEY)||"null"))}catch(e){return blankState()}
}
let state=load();
let staged=[]; // deliberately session-only, matching the Pyto workflow
let nextStage=1;
let page="dashboard";
let orderDraft={currency:"USD",mode:"normal",denom:100,customer:"",amount:"",result:null};

function save(){localStorage.setItem(KEY,JSON.stringify(state))}
function fmt(c,n){return CURRENCIES[c].symbol+Math.trunc(n).toLocaleString("en-US")}
function parseAmount(text,c,allowZero=false){
  let s=String(text??"").trim().toLowerCase().replaceAll(",","").replaceAll(" ","").replaceAll(CURRENCIES[c].symbol,"");
  if(!s && allowZero)return 0;
  let mult=1;
  if(s.endsWith("k")){mult=1000;s=s.slice(0,-1)}
  else if(s.endsWith("m")){mult=1000000;s=s.slice(0,-1)}
  const v=Number(s)*mult;
  if(!Number.isFinite(v)||!Number.isInteger(v)||(allowZero?v<0:v<=0))throw new Error("Enter a valid whole amount, such as 50000, 50k, or 1.5m.");
  if(v%CURRENCIES[c].minimum)throw new Error(`${c} amounts must be a multiple of ${fmt(c,CURRENCIES[c].minimum)}.`);
  return v;
}
function inv(c){return Object.fromEntries(CURRENCIES[c].denoms.map(d=>[d,Number(state.currencies[c].denoms[d])||0]))}
function value(c,i){return CURRENCIES[c].denoms.reduce((s,d)=>s+d*(i[d]||0),0)}
function reserved(c){
  const r=Object.fromEntries(CURRENCIES[c].denoms.map(d=>[d,0]));
  staged.filter(o=>o.currency===c).forEach(o=>CURRENCIES[c].denoms.forEach(d=>r[d]+=Number(o.mix[d]||0)));
  return r;
}
function available(c){const a=inv(c),r=reserved(c);return Object.fromEntries(CURRENCIES[c].denoms.map(d=>[d,a[d]-r[d]]))}
function stackCode(c,mix){
  const stacks=[], loose=[];
  for(const d of CURRENCIES[c].denoms){
    const bills=Number(mix[d]||0), full=Math.floor(bills/STACK_SIZE), rem=bills%STACK_SIZE;
    stacks.push(full);
    if(rem)loose.push(`${rem}×${fmt(c,d)}`);
  }
  return stacks.join("|")+(loose.length?` + ${loose.join(", ")}`:"");
}
function legend(c){return CURRENCIES[c].denoms.map(d=>fmt(c,d)).join(" | ")}
function gcd(a,b){while(b){[a,b]=[b,a%b]}return a}
function proportionalCost(c,used,i,amount){
  const total=value(c,i); if(total<=0)return Infinity;
  const f=amount/total; let score=0;
  for(const d of CURRENCIES[c].denoms){const owned=i[d];if(owned){const ideal=owned*f;score+=((used[d]-ideal)**2)/owned}else if(used[d])return Infinity}
  return score;
}
function brokenCount(c,u){return CURRENCIES[c].denoms.filter(d=>(u[d]||0)%STACK_SIZE!==0).length}
function looseCount(c,u){return CURRENCIES[c].denoms.reduce((s,d)=>s+(u[d]||0)%STACK_SIZE,0)}
function compareKey(a,b){for(let i=0;i<a.length;i++){if(a[i]<b[i])return -1;if(a[i]>b[i])return 1}return 0}

function fullStackSolution(c,amount,i){
  const ds=CURRENCIES[c].denoms, avail=Object.fromEntries(ds.map(d=>[d,Math.floor(i[d]/STACK_SIZE)]));
  const vals=Object.fromEntries(ds.map(d=>[d,d*STACK_SIZE])); let best=null,bkey=null;
  function rec(idx,rem,chosen){
    const d=ds[idx],sv=vals[d];
    if(idx===ds.length-1){
      if(rem<0||rem%sv)return; const count=rem/sv;if(count>avail[d])return;
      chosen[d]=count;const used=Object.fromEntries(ds.map(x=>[x,(chosen[x]||0)*STACK_SIZE]));
      const key=[proportionalCost(c,used,i,amount),Object.values(chosen).reduce((a,b)=>a+b,0),...ds.map(x=>-(chosen[x]||0))];
      if(!bkey||compareKey(key,bkey)<0){bkey=key;best={...used}};return;
    }
    let lower=0;for(let j=idx+1;j<ds.length;j++)lower+=avail[ds[j]]*vals[ds[j]];
    const min=Math.max(0,Math.ceil((rem-lower)/sv)),max=Math.min(avail[d],Math.floor(rem/sv));
    for(let n=min;n<=max;n++){chosen[d]=n;rec(idx+1,rem-n*sv,chosen)}
  }
  if(amount>0)rec(0,amount,{});
  return best;
}
function pairCandidates(a,b,rem,maxA,maxB){
  if(rem<0||rem%gcd(a,b))return [];const out=[],mx=Math.min(maxA,Math.floor(rem/a));
  for(let x=0;x<=mx;x++){const rest=rem-a*x;if(rest>=0&&rest%b===0){const y=rest/b;if(y>=0&&y<=maxB)out.push([x,y])}}
  return out;
}
function fallbackSolution(c,amount,i){
  const ds=CURRENCIES[c].denoms;let best=null,bkey=null;
  const consider=u=>{const key=[brokenCount(c,u),looseCount(c,u),proportionalCost(c,u,i,amount),Object.values(u).reduce((a,b)=>a+b,0),...ds.map(d=>-u[d])];if(!bkey||compareKey(key,bkey)<0){bkey=key;best={...u}}};
  if(ds.length===3){
    const [d0,d1,d2]=ds,max0=Math.min(i[d0],Math.floor(amount/d0));
    for(let x0=0;x0<=max0;x0++){const rem=amount-d0*x0;for(const [x1,x2] of pairCandidates(d1,d2,rem,i[d1],i[d2]))consider({[d0]:x0,[d1]:x1,[d2]:x2})}
  } else {
    const [d0,d1,d2,d3]=ds,max0=Math.min(i[d0],Math.floor(amount/d0));
    for(let x0=0;x0<=max0;x0++){const r0=amount-d0*x0,max1=Math.min(i[d1],Math.floor(r0/d1));for(let x1=0;x1<=max1;x1++){const r1=r0-d1*x1;for(const [x2,x3] of pairCandidates(d2,d3,r1,i[d2],i[d3]))consider({[d0]:x0,[d1]:x1,[d2]:x2,[d3]:x3})}}
  }
  return best;
}
function solve(c,amount,i){
  if(amount<=0||amount>value(c,i)||amount%CURRENCIES[c].minimum)return null;
  let mix=fullStackSolution(c,amount,i),full=!!mix;if(!mix)mix=fallbackSolution(c,amount,i);if(!mix)return null;
  return {amount,mix,full_stacks_only:full};
}
function solveSingle(c,amount,i,d){
  if(amount<=0||amount%d)return null;const n=amount/d;if(n>i[d])return null;
  const mix=Object.fromEntries(CURRENCIES[c].denoms.map(x=>[x,0]));mix[d]=n;return {amount,mix,full_stacks_only:n%STACK_SIZE===0};
}
function toast(msg){const t=$("#toast");t.textContent=msg;t.classList.add("show");clearTimeout(toast._t);toast._t=setTimeout(()=>t.classList.remove("show"),2600)}
function setPage(p){page=p;$$(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.page===p));render()}
function title(t){$("#pageTitle").textContent=t}
function totalLifetime(){return CODES.reduce((s,c)=>s+state.currencies[c].lifetime_ordered,0)}
function stagedTotal(c){return staged.filter(o=>o.currency===c).reduce((s,o)=>s+o.amount,0)}

function render(){
  if(page==="dashboard")renderDashboard();
  if(page==="orders")renderOrders();
  if(page==="inventory")renderInventory();
  if(page==="history")renderHistory();
}
function renderDashboard(){
  title("Dashboard");
  $("#main").innerHTML=`
    <div class="grid">${CODES.map(c=>`<div class="card">
      <div class="card-title">${c} Inventory</div><div class="big">${fmt(c,value(c,inv(c)))}</div>
      <div class="sub">${Object.values(inv(c)).reduce((a,b)=>a+b,0).toLocaleString()} bills${stagedTotal(c)?` • ${fmt(c,stagedTotal(c))} staged`:""}</div>
    </div>`).join("")}</div>
    <div class="section-head"><h2>Quick actions</h2></div>
    <div class="stack">
      <button class="btn primary" id="newOrder">Stage a new order</button>
      <button class="btn" id="viewBatch">Review staged batch (${staged.length})</button>
      <button class="btn" id="pastOrder">Add past order</button>
    </div>
    <div class="section-head"><h2>Lifetime ordered</h2></div>
    <div class="grid">${CODES.map(c=>`<div class="card"><div class="card-title">${c}</div><div class="big">${fmt(c,state.currencies[c].lifetime_ordered)}</div></div>`).join("")}</div>
    <div class="section-head"><h2>Status</h2></div>
    <div class="card full"><div class="card-title">Local data</div><div class="big">${state.orders.length} orders</div><div class="sub">${state.customers.length} customers • ${VERSION} • data stays on this device</div></div>`;
  $("#newOrder").onclick=()=>setPage("orders");
  $("#viewBatch").onclick=openBatch;
  $("#pastOrder").onclick=openPastOrder;
}
function currencySegment(selected,on){
  return `<div class="segmented">${CODES.map(c=>`<button data-c="${c}" class="${c===selected?"active":""}">${c}</button>`).join("")}</div>`;
}
function renderOrders(){
  title("Orders");
  const c=orderDraft.currency;
  if(!CURRENCIES[c].denoms.includes(orderDraft.denom))orderDraft.denom=CURRENCIES[c].denoms[0];
  $("#main").innerHTML=`
    <div class="card stack">
      <label class="field">Customer
        <select id="customer"><option value="">Select customer</option>${state.customers.map(x=>`<option ${x===orderDraft.customer?"selected":""}>${esc(x)}</option>`).join("")}</select>
      </label>
      <div class="row"><input id="newCustomer" placeholder="New customer name"><button class="btn small" id="addCustomer">Add</button></div>
      <label class="field">Currency ${currencySegment(c)}</label>
      <label class="field">Bill requirement
        <div class="segmented"><button id="modeNormal" class="${orderDraft.mode==="normal"?"active":""}">Normal Mix</button><button id="modeSingle" class="${orderDraft.mode==="single"?"active":""}">Single Denom</button></div>
      </label>
      ${orderDraft.mode==="single"?`<label class="field">Required bill<select id="denom">${CURRENCIES[c].denoms.map(d=>`<option value="${d}" ${d===orderDraft.denom?"selected":""}>${fmt(c,d)}</option>`).join("")}</select></label>`:""}
      <label class="field">Order amount<input id="amount" inputmode="decimal" value="${esc(orderDraft.amount)}" placeholder="50k, 2.5k, 1m…"></label>
      <div class="sub">Available now: ${fmt(c,value(c,available(c)))}${stagedTotal(c)?` after ${fmt(c,stagedTotal(c))} staged`:""}</div>
      <button class="btn primary" id="calculate">Calculate mix</button>
    </div>
    <div id="resultArea"></div>`;
  $$(".segmented [data-c]").forEach(b=>b.onclick=()=>{orderDraft.currency=b.dataset.c;orderDraft.denom=CURRENCIES[b.dataset.c].denoms[0];orderDraft.result=null;renderOrders()});
  $("#customer").onchange=e=>orderDraft.customer=e.target.value;
  $("#amount").oninput=e=>orderDraft.amount=e.target.value;
  $("#addCustomer").onclick=()=>{const n=$("#newCustomer").value.trim();if(!n)return toast("Enter a customer name.");if(!state.customers.some(x=>x.toLowerCase()===n.toLowerCase()))state.customers.push(n);state.customers.sort((a,b)=>a.localeCompare(b));orderDraft.customer=n;save();renderOrders()};
  $("#modeNormal").onclick=()=>{orderDraft.mode="normal";orderDraft.result=null;renderOrders()};
  $("#modeSingle").onclick=()=>{orderDraft.mode="single";orderDraft.result=null;renderOrders()};
  if($("#denom"))$("#denom").onchange=e=>orderDraft.denom=Number(e.target.value);
  $("#calculate").onclick=calculateOrder;
  if(orderDraft.result)showOrderResult();
}
function calculateOrder(){
  try{
    const c=orderDraft.currency,a=parseAmount(orderDraft.amount,c),av=available(c);
    const r=orderDraft.mode==="single"?solveSingle(c,a,av,orderDraft.denom):solve(c,a,av);
    if(!r){
      if(orderDraft.mode==="single"){
        if(a%orderDraft.denom)throw new Error(`${fmt(c,a)} cannot be made exactly with ${fmt(c,orderDraft.denom)} bills.`);
        throw new Error(`Not enough ${fmt(c,orderDraft.denom)} bills available.`);
      }
      throw new Error("No exact bill combination can make that amount from available inventory.");
    }
    orderDraft.result=r;showOrderResult();
  }catch(e){orderDraft.result=null;$("#resultArea").innerHTML=`<div class="notice warning" style="margin-top:12px">${esc(e.message)}</div>`}
}
function showOrderResult(){
  const r=orderDraft.result,c=orderDraft.currency;
  $("#resultArea").innerHTML=`<div class="card" style="margin-top:12px">
    <div class="list-top"><div><div class="card-title">${orderDraft.mode==="single"?"Single denomination":"Calculated mix"}</div><div class="big">${fmt(c,r.amount)}</div></div><span class="badge">${r.full_stacks_only?"FULL STACKS":"STACK BREAK"}</span></div>
    <div class="mix">${legend(c)}<br><strong>${stackCode(c,r.mix)}</strong></div>
    <div class="denom-grid" style="margin-top:12px">${CURRENCIES[c].denoms.filter(d=>r.mix[d]).map(d=>{const n=r.mix[d],s=Math.floor(n/100),l=n%100;return `<div class="denom-card"><div class="denom-name">${fmt(c,d)}</div><div class="denom-count">${n.toLocaleString()} bills</div><strong>${s} stack${s===1?"":"s"}${l?` + ${l} loose`:""}</strong></div>`}).join("")}</div>
    <button class="btn primary" style="width:100%;margin-top:14px" id="stageIt">Stage order</button>
  </div>`;
  $("#stageIt").onclick=()=>{
    if(!orderDraft.customer)return toast("Select or add a customer first.");
    staged.push({stage_id:nextStage++,customer:orderDraft.customer,currency:c,amount:r.amount,mix:{...r.mix}});
    orderDraft.amount="";orderDraft.result=null;toast("Order staged. Permanent inventory is unchanged.");renderOrders();
  };
}
function openBatch(){
  modal("Staged batch", staged.length?`
    <div class="notice">Staged orders are temporary. They are not saved to permanent inventory/history until you commit the batch.</div>
    <div class="list" style="margin-top:12px">${staged.map(o=>`<div class="list-item">
      <div class="list-top"><div class="list-title">S#${o.stage_id} ${esc(o.customer)}</div><div class="amount">${fmt(o.currency,o.amount)}</div></div>
      <div class="meta">${o.currency} • ${legend(o.currency)}</div><div class="mix">${stackCode(o.currency,o.mix)}</div>
      <button class="btn small ghost release" data-id="${o.stage_id}" style="margin-top:10px">Release</button>
    </div>`).join("")}</div>
    <div class="row" style="margin-top:14px"><button class="btn danger grow" id="clearBatch">Clear batch</button><button class="btn primary grow" id="commitBatch">Commit batch</button></div>
  `:`<div class="empty">No staged orders.</div>`);
  $$(".release").forEach(b=>b.onclick=()=>{staged=staged.filter(o=>o.stage_id!==Number(b.dataset.id));closeModal();openBatch();render()});
  if($("#clearBatch"))$("#clearBatch").onclick=()=>{if(confirm("Release every staged order? Nothing permanent will change.")){staged=[];closeModal();render();toast("Staged batch cleared.")}};
  if($("#commitBatch"))$("#commitBatch").onclick=commitBatch;
}
function commitBatch(){
  if(!staged.length)return;
  for(const c of CODES){
    const a=inv(c),r=reserved(c);
    for(const d of CURRENCIES[c].denoms)if(r[d]>a[d])return toast("Inventory changed. Recalculate the staged batch.");
  }
  const stamp=new Date().toISOString();
  for(const c of CODES){const r=reserved(c);for(const d of CURRENCIES[c].denoms)state.currencies[c].denoms[d]-=r[d]}
  for(const s of staged){
    state.orders.push({id:state.next_order_id++,customer:s.customer,currency:s.currency,amount:s.amount,timestamp:stamp,historical:false});
    state.currencies[s.currency].lifetime_ordered+=s.amount;
  }
  const n=staged.length;staged=[];save();closeModal();render();toast(`Committed ${n} order${n===1?"":"s"}.`);
}
function openPastOrder(){
  modal("Add past order",`<div class="stack">
    <div class="notice">Adds to history and Lifetime Ordered without changing current inventory.</div>
    <label class="field">Customer<select id="pastCustomer"><option value="">Select customer</option>${state.customers.map(x=>`<option>${esc(x)}</option>`).join("")}</select></label>
    <label class="field">Currency ${currencySegment("USD")}</label>
    <label class="field">Amount<input id="pastAmount" placeholder="50k, 1m…"></label>
    <label class="field">Original date/time (optional)<input id="pastTime" type="datetime-local"></label>
    <button class="btn primary" id="addPast">Add past order</button>
  </div>`);
  let c="USD";$$(".modal [data-c]").forEach(b=>b.onclick=()=>{c=b.dataset.c;$$(".modal [data-c]").forEach(x=>x.classList.toggle("active",x.dataset.c===c))});
  $("#addPast").onclick=()=>{try{const customer=$("#pastCustomer").value;if(!customer)throw new Error("Select a customer.");const amount=parseAmount($("#pastAmount").value,c);const ts=$("#pastTime").value?new Date($("#pastTime").value).toISOString():"";state.orders.push({id:state.next_order_id++,customer,currency:c,amount,timestamp:ts,historical:true});state.currencies[c].lifetime_ordered+=amount;save();closeModal();render();toast("Past order added.")}catch(e){toast(e.message)}};
}
function renderInventory(){
  title("Inventory");
  $("#main").innerHTML=`<div class="notice">Inventory entry is by <strong>full 100-bill stacks</strong>. Loose bills created by committed orders are retained automatically.</div>
    ${CODES.map(c=>`<div class="section-head"><h2>${c} — ${CURRENCIES[c].name}</h2><span class="badge">${fmt(c,value(c,inv(c)))}</span></div>
    <div class="denom-grid">${CURRENCIES[c].denoms.map(d=>{const bills=inv(c)[d],stacks=Math.floor(bills/100),loose=bills%100;return `<div class="denom-card">
      <div class="denom-name">${fmt(c,d)}</div><div class="denom-count">${bills.toLocaleString()} bills${loose?` • ${loose} loose`:""}</div>
      <label class="field">Full stacks<input inputmode="numeric" class="stackInput" data-c="${c}" data-d="${d}" value="${stacks}"></label>
    </div>`}).join("")}</div>`).join("")}
    <button class="btn primary" style="width:100%;margin-top:20px" id="saveInventory">Save inventory</button>`;
  $("#saveInventory").onclick=()=>{
    try{
      $$(".stackInput").forEach(x=>{const c=x.dataset.c,d=Number(x.dataset.d),n=Number(String(x.value).replaceAll(",","").trim());if(!Number.isInteger(n)||n<0)throw new Error("Stack counts must be non-negative whole numbers.");const loose=state.currencies[c].denoms[d]%100;state.currencies[c].denoms[d]=n*100+loose});
      save();renderInventory();toast("Inventory saved.");
    }catch(e){toast(e.message)}
  };
}
function prettyTime(s){if(!s)return "—";const d=new Date(s);return Number.isNaN(d.getTime())?s:d.toLocaleString()}
function renderHistory(){
  title("History");
  const q=(renderHistory.query||"").toLowerCase(),orders=[...state.orders].sort((a,b)=>b.id-a.id).filter(o=>!q||`${o.id} ${o.customer} ${o.currency} ${o.amount}`.toLowerCase().includes(q));
  $("#main").innerHTML=`<div class="row"><input id="historySearch" class="grow" placeholder="Search customer, order #, currency…" value="${esc(renderHistory.query||"")}"><button class="btn small" id="statsBtn">Stats</button></div>
    <div class="section-head"><h2>${orders.length} order${orders.length===1?"":"s"}</h2></div>
    <div class="list">${orders.length?orders.map(o=>`<div class="list-item history-item" data-id="${o.id}">
      <div class="list-top"><div class="list-title">#${o.id} ${esc(o.customer)}</div><div class="amount">${fmt(o.currency,o.amount)}</div></div>
      <div class="meta">${o.currency} • ${prettyTime(o.timestamp)}${o.historical?" • Past order":""}</div>
    </div>`).join(""):`<div class="empty">No matching orders.</div>`}</div>`;
  $("#historySearch").oninput=e=>{renderHistory.query=e.target.value;renderHistory()};
  $("#statsBtn").onclick=openStats;
  $$(".history-item").forEach(x=>x.onclick=()=>openOrder(Number(x.dataset.id)));
}
function openOrder(id){
  const o=state.orders.find(x=>x.id===id);if(!o)return;
  modal(`Order #${o.id}`,`<div class="card"><div class="card-title">${esc(o.customer)}</div><div class="big">${fmt(o.currency,o.amount)}</div><div class="sub">${o.currency} • ${prettyTime(o.timestamp)}</div></div>
    <div class="notice" style="margin-top:12px">Permanent history does not retain the staged bill mix, matching the current tracker behavior.</div>
    <button class="btn danger" style="width:100%;margin-top:14px" id="deleteOrder">Delete order</button>`);
  $("#deleteOrder").onclick=()=>{if(confirm(`Delete order #${o.id}? This also subtracts ${fmt(o.currency,o.amount)} from Lifetime Ordered.`)){state.orders=state.orders.filter(x=>x.id!==id);state.currencies[o.currency].lifetime_ordered=Math.max(0,state.currencies[o.currency].lifetime_ordered-o.amount);save();closeModal();renderHistory();toast("Order deleted.")}};
}
function openStats(){
  modal("Lifetime stats",`<div class="grid">${CODES.map(c=>`<div class="card"><div class="card-title">${c}</div><div class="big">${fmt(c,state.currencies[c].lifetime_ordered)}</div></div>`).join("")}</div>
  <hr><h3>Edit lifetime totals</h3><div class="stack" style="margin-top:10px">${CODES.map(c=>`<label class="field">${c}<input class="lifeEdit" data-c="${c}" value="${state.currencies[c].lifetime_ordered}"></label>`).join("")}</div>
  <button class="btn primary" style="width:100%;margin-top:12px" id="saveLife">Save totals</button>
  <button class="btn danger" style="width:100%;margin-top:10px" id="resetOrders">Reset all order data</button>`);
  $("#saveLife").onclick=()=>{try{$$(".lifeEdit").forEach(x=>state.currencies[x.dataset.c].lifetime_ordered=parseAmount(x.value,x.dataset.c,true));save();closeModal();render();toast("Lifetime totals saved.")}catch(e){toast(e.message)}};
  $("#resetOrders").onclick=()=>{if(confirm("Clear order history, zero all Lifetime Ordered totals, and reset the next order to #1? Inventory and customers are preserved.")){state.orders=[];state.next_order_id=1;CODES.forEach(c=>state.currencies[c].lifetime_ordered=0);save();closeModal();render();toast("Order data reset.")}};
}
function modal(name,html){
  $("#modalRoot").innerHTML=`<div class="modal-backdrop"><div class="modal"><div class="modal-head"><h2>${esc(name)}</h2><button class="icon-btn" id="closeModal">×</button></div>${html}</div></div>`;
  $("#closeModal").onclick=closeModal;$(".modal-backdrop").onclick=e=>{if(e.target.classList.contains("modal-backdrop"))closeModal()};
}
function closeModal(){$("#modalRoot").innerHTML=""}
function openData(){
  modal("Data & settings",`<div class="stack">
    <div class="notice"><strong>${VERSION}</strong><br>Your tracker database is stored in this browser/PWA on this device. The public GitHub repository contains the app code, not your inventory or orders.</div>
    <button class="btn" id="exportBtn">Export JSON backup</button>
    <label class="btn" style="text-align:center">Import JSON backup<input id="importFile" type="file" accept=".json,application/json" hidden></label>
    <button class="btn" id="diagBtn">Diagnostics</button>
    <button class="btn danger" id="wipeBtn">Erase all local app data</button>
  </div>`);
  $("#exportBtn").onclick=exportBackup;
  $("#importFile").onchange=importBackup;
  $("#diagBtn").onclick=()=>modal("Diagnostics",`<div class="mix">Version: ${VERSION}<br>Orders: ${state.orders.length}<br>Customers: ${state.customers.length}<br>Staged: ${staged.length}<br>Storage: ${localStorage.getItem(KEY)?.length||0} chars<br>Online: ${navigator.onLine}<br>Service worker: ${"serviceWorker" in navigator}</div>`);
  $("#wipeBtn").onclick=()=>{if(confirm("Erase inventory, customers, orders, and lifetime totals from this device? Export a backup first if needed.")){state=blankState();staged=[];nextStage=1;save();closeModal();render();toast("Local data erased.")}};
}
function exportBackup(){
  const blob=new Blob([JSON.stringify({app:"Cash Cleaner Companion",version:VERSION,exported_at:new Date().toISOString(),data:state},null,2)],{type:"application/json"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`cash-cleaner-backup-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function importBackup(e){
  const f=e.target.files?.[0];if(!f)return;const r=new FileReader();
  r.onload=()=>{try{const raw=JSON.parse(r.result),incoming=raw.data||raw;if(!confirm("Replace current permanent tracker data with this backup? Staged orders will be cleared."))return;state=normalizeState(incoming);staged=[];nextStage=1;save();closeModal();render();toast("Backup imported.")}catch(err){toast("That file is not a valid backup.")}};
  r.readAsText(f);
}

$$(".nav-btn").forEach(b=>b.onclick=()=>setPage(b.dataset.page));
$("#menuBtn").onclick=openData;
window.addEventListener("error",e=>toast(`Error: ${e.message}`));
window.addEventListener("unhandledrejection",e=>toast(`Error: ${e.reason?.message||e.reason||"Unknown error"}`));
if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./service-worker.js").catch(()=>{}));
render();
})();
