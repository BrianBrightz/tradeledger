import {loadData,saveData as saveLocalData,resetData,freshId,listAccounts,createAccount,switchAccount,getAccountStoreSnapshot,setStorageUser,getLegacyAccountIds,hasStorageData,restoreAccountStoreFromCloud,restoreMissingAccountsFromCloud,replaceAccountFromCloud,getCloudSyncBaseline,setCloudSyncBaseline,removeAccount,setStorageGuest} from "./storage.js";
import {money,pct,esc,num,sum,closed,download,csvCell,dateOnly} from "./utils.js";
import {validateTrade,estimate,lotByRisk} from "./calculator.js";
import {exportImages,importImages,putImage,getImage,deleteImage,clearImages} from "./attachments.js";
import {analyze} from "./analytics.js";
import {accountSummary} from "./account.js";
import {dailyResults} from "./calendar.js";
import {validateTradeRecord} from "./journal.js";
import {newPlan} from "./planner.js";
import {validateProfile} from "./settings.js";
import {TRADE_COLUMNS,csvEncode,parseCSV} from "./import-export.js";
import {getCurrentUser,signInWithEmail,signOutUser,watchAuthState} from "./auth.js";
import {supabase} from "./supabase.js";

let data=null, view="dashboard", calcMode="lots", calendarMonth=new Date(), selectedDay="", dashboardRange="all", dashboardFrom="", dashboardTo="", dashboardInstrument="", dashboardStrategy="", analyticsFrom="", analyticsTo="";
let cloudSyncUserId=null, cloudSyncTimer=null, cloudSyncPending=false, cloudSyncRevision=0, cloudSyncChain=Promise.resolve(), cloudSyncStatus="checking", cloudSyncRetryDelay=5000;
let activeWorkspaceUserId=null,guestMode=false;
let subscriptionState={loading:true,plan:"free",status:"free",periodEnd:null,cancelAtPeriodEnd:false,error:""};
async function loadSubscriptionStatus(userId){
  subscriptionState={loading:true,plan:"free",status:"unknown",periodEnd:null,cancelAtPeriodEnd:false,error:""};
  try{
    const {data:row,error}=await supabase.from("subscriptions")
      .select("plan_code,status,current_period_end,cancel_at_period_end")
      .eq("user_id",userId).maybeSingle();
    if(error)throw error;
    if(!row){
      subscriptionState={loading:false,plan:"free",status:"free",periodEnd:null,cancelAtPeriodEnd:false,error:""};
      return;
    }
    subscriptionState={
      loading:false,
      plan:row.plan_code==="pro"?"pro":"free",
      status:String(row.status||"unknown"),
      periodEnd:row.current_period_end||null,
      cancelAtPeriodEnd:row.cancel_at_period_end===true,
      error:""
    };
  }catch(error){
    console.warn("Subscription status could not be loaded:",error);
    subscriptionState={loading:false,plan:"unknown",status:"unavailable",periodEnd:null,cancelAtPeriodEnd:false,error:"Subscription status is temporarily unavailable. Your trading workspace remains unchanged."};
  }
}
function pendingSyncKey(userId){return "tradeledger.cloud-sync-pending.v1."+String(userId||"");}
function markCloudSyncPending(userId){if(userId)try{localStorage.setItem(pendingSyncKey(userId),"1");}catch(e){console.warn("Could not persist the cloud retry marker.",e);}}
function clearCloudSyncPending(userId){if(userId)try{localStorage.removeItem(pendingSyncKey(userId));}catch(e){console.warn("Could not clear the cloud retry marker.",e);}}
function updateCloudStatus(state,label,detail=""){cloudSyncStatus=state;const el=$("#cloud-status");if(el){el.dataset.state=state;el.querySelector("span").textContent=label;el.title=detail||label;}}
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const root=$("#view"), notice=$("#notice");
const profile=symbol=>data.profiles.find(p=>p.symbol.toUpperCase()===String(symbol).toUpperCase());
function saveData(value){
  saveLocalData(value);
  if(cloudSyncUserId)scheduleCloudSync();
}
function stableJson(value){
  if(Array.isArray(value))return "["+value.map(stableJson).join(",")+"]";
  if(value&&typeof value==="object")return "{"+Object.keys(value).sort().map(key=>JSON.stringify(key)+":"+stableJson(value[key])).join(",")+"}";
  return JSON.stringify(value);
}
function scheduleCloudSync(){
  if(!cloudSyncUserId||!data)return;
  cloudSyncPending=true;
  markCloudSyncPending(cloudSyncUserId);
  updateCloudStatus(navigator.onLine?"pending":"offline",navigator.onLine?"SYNC PENDING":"OFFLINE · SAVED LOCALLY",navigator.onLine?"A cloud save is queued.":"Changes are stored on this device and will sync when internet returns.");
  cloudSyncRevision++;
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer=setTimeout(()=>{
    if(!navigator.onLine){updateCloudStatus("offline","OFFLINE · SAVED LOCALLY","Changes are stored on this device and will sync when internet returns.");toast("Saved on this device. Cloud sync is waiting for an internet connection.");return;}
    const userId=cloudSyncUserId, revision=cloudSyncRevision;
    updateCloudStatus("syncing","SYNCING…","TradeLedger is checking and saving your changes to the cloud.");
    cloudSyncChain=cloudSyncChain.then(()=>syncAccountsToCloud(userId,revision)).catch(error=>{
      if(cloudSyncUserId===userId){const conflict=String(error?.message||"").includes("Sync paused to protect your data");if(conflict){cloudSyncPending=false;clearCloudSyncPending(userId);updateCloudStatus("conflict","REVIEW CONFLICT",error?.message||"Review the cloud conflict before syncing again.");}else{cloudSyncPending=true;markCloudSyncPending(userId);updateCloudStatus(navigator.onLine?"error":"offline",navigator.onLine?"SYNC FAILED":"OFFLINE · SAVED LOCALLY",error?.message||"Your changes remain saved on this device.");if(navigator.onLine){const delay=cloudSyncRetryDelay;cloudSyncRetryDelay=Math.min(cloudSyncRetryDelay*2,60000);clearTimeout(cloudSyncTimer);cloudSyncTimer=setTimeout(()=>{if(cloudSyncUserId===userId&&cloudSyncPending&&navigator.onLine)scheduleCloudSync();},delay);}}toast("Saved locally, but cloud sync failed: "+(error?.message||"Please try again when online."),true);}
    });
  },1200);
}
const SCREENSHOT_DELETE_SUFFIX=".screenshot-deletions.v1";
function getPendingScreenshotDeletions(userId){try{const raw=localStorage.getItem(pendingSyncKey(userId)+SCREENSHOT_DELETE_SUFFIX);const ids=raw?JSON.parse(raw):[];if(!Array.isArray(ids))throw new Error("Invalid screenshot deletion queue.");return [...new Set(ids.map(String).filter(Boolean))];}catch(e){throw new Error("Screenshot deletion history could not be read safely. Cloud screenshot cleanup is paused.");}}
function markScreenshotForCloudDeletion(userId,id){if(!userId||!id)return;const ids=getPendingScreenshotDeletions(userId);if(!ids.includes(String(id)))ids.push(String(id));localStorage.setItem(pendingSyncKey(userId)+SCREENSHOT_DELETE_SUFFIX,JSON.stringify(ids));}
function clearScreenshotDeletionQueue(userId,remaining){const key=pendingSyncKey(userId)+SCREENSHOT_DELETE_SUFFIX;if(remaining.length)localStorage.setItem(key,JSON.stringify(remaining));else localStorage.removeItem(key);}
async function syncScreenshotsToCloud(userId,snapshot){
  const uploaded=new Set(),activeIds=new Set();
  for(const account of snapshot.accounts)for(const trade of account.data.trades||[])if(trade.screenshotId)activeIds.add(String(trade.screenshotId));
  for(const account of snapshot.accounts){
    for(const trade of account.data.trades||[]){
      const id=String(trade.screenshotId||"");
      if(!id||uploaded.has(id))continue;
      const image=await getImage(id);
      const path=userId+"/"+id;
      if(!image?.blob){
        const {data:objects,error:listError}=await supabase.storage.from("trade-screenshots").list(userId,{search:id});
        if(listError)throw new Error("Could not verify screenshot "+id+" in cloud storage: "+listError.message);
        if((objects||[]).some(object=>object.name===id)){
          uploaded.add(id);
          continue;
        }
        throw new Error("Screenshot "+id+" is attached to a trade but its local image is missing and no cloud copy was found. The trade record is safe; screenshot sync is paused so it is not reported as complete.");
      }
      if(typeof image.blob.arrayBuffer!=="function")throw new Error("Screenshot "+id+" is stored in an unsupported browser format. The trade is safe; please reselect the screenshot when editing it.");
      const imageBytes=await image.blob.arrayBuffer();
      if(!imageBytes.byteLength)throw new Error("Screenshot "+id+" has no image data in local storage. The trade is safe; please reselect the original image when editing it.");
      const contentType=image.type||image.blob.type||"image/jpeg";
      const {error}=await supabase.storage.from("trade-screenshots").upload(path,imageBytes,{contentType,upsert:true});
      if(error)throw new Error("Screenshot "+id+" could not be uploaded: "+error.message);
      uploaded.add(id);
    }
  }
  const queued=getPendingScreenshotDeletions(userId),remaining=[];
  for(const id of queued){
    if(activeIds.has(id))continue;
    const {error}=await supabase.storage.from("trade-screenshots").remove([userId+"/"+id]);
    if(error){remaining.push(id);throw error;}
  }
  clearScreenshotDeletionQueue(userId,remaining);
}
async function restoreScreenshotsFromCloud(userId,rows){
  const ids=new Set();
  for(const row of rows||[]){
    for(const trade of row.account_data?.trades||[]){
      if(trade.screenshotId)ids.add(String(trade.screenshotId));
    }
  }
  for(const id of ids){
    const localImage=await getImage(id);
    if(localImage?.blob)continue;
    const {data:blob,error}=await supabase.storage.from("trade-screenshots").download(userId+"/"+id);
    if(error){
      console.warn("A cloud screenshot could not be restored:",id,error.message);
      continue;
    }
    if(blob)await putImage(id,new File([blob],"chart-"+id,{type:blob.type||"image/jpeg"}));
  }
}
async function syncAccountsToCloud(userId,revision){
  if(!cloudSyncPending||!data||cloudSyncUserId!==userId)return;
  const snapshot=getAccountStoreSnapshot(data);
  const user=await getCurrentUser();
  if(!user?.id||user.id!==userId)throw new Error("Your login changed before sync. No cloud records were changed.");
  const {data:cloudRows,error:readError}=await supabase.from("trading_accounts")
    .select("id,name,account_data,updated_at").eq("user_id",userId);
  if(readError)throw readError;
  const cloudById=new Map((cloudRows||[]).map(row=>[String(row.id),row]));
  const baseline=getCloudSyncBaseline();
  const operations=[],conflicts=[];
  for(const account of snapshot.accounts){
    const id=String(account.id),cloud=cloudById.get(id),localState={name:account.name,data:account.data};
    const prior=baseline[id];
    if(!cloud){
      if(prior)conflicts.push(account.name+" (cloud copy is missing)");
      else operations.push({type:"insert",account});
      continue;
    }
    const cloudState={name:cloud.name,data:cloud.account_data};
    if(!prior){
      if(stableJson(localState)===stableJson(cloudState))baseline[id]=localState;
      else conflicts.push(account.name+" (no shared sync baseline exists)");
      continue;
    }
    const localChanged=stableJson(localState)!==stableJson(prior);
    const cloudChanged=stableJson(cloudState)!==stableJson(prior);
    if(cloudChanged&&stableJson(localState)===stableJson(cloudState)){
      baseline[id]=localState;
      continue;
    }
    if(cloudChanged){
      conflicts.push(account.name+(localChanged?" (both device and cloud changed)":" (newer cloud changes need to be restored)"));
      continue;
    }
    if(localChanged)operations.push({type:"update",account,cloud});
  }
  if(conflicts.length){
    setCloudSyncBaseline(baseline);
    cloudSyncPending=false;
    throw new Error("Sync paused to protect your data. Review: "+conflicts.join("; ")+". No conflicting account was overwritten. Use the cloud comparison/recovery tools before continuing.");
  }
  for(const operation of operations){
    const account=operation.account,localState={name:account.name,data:account.data},now=new Date().toISOString();
    if(operation.type==="insert"){
      const {error}=await supabase.from("trading_accounts").insert({
        id:account.id,user_id:userId,name:account.name,account_data:account.data,
        created_at:account.createdAt,updated_at:now
      });
      if(error)throw error;
    }else{
      const {data:updatedRows,error}=await supabase.from("trading_accounts")
        .update({name:account.name,account_data:account.data,updated_at:now})
        .eq("id",account.id).eq("user_id",userId).eq("updated_at",operation.cloud.updated_at).select("id");
      if(error)throw error;
      if(!updatedRows?.length)throw new Error("Cloud account "+account.name+" changed during sync. The update was stopped to prevent overwriting newer data.");
    }
    baseline[String(account.id)]=localState;
  }
  setCloudSyncBaseline(baseline);
  await syncScreenshotsToCloud(userId,snapshot);
  const {data:latestCloudRows,error:latestCloudError}=await supabase.from("trading_accounts").select("id,name,account_data").eq("user_id",userId);
  if(latestCloudError)throw latestCloudError;
  await restoreScreenshotsFromCloud(userId,latestCloudRows||[]);
  if(cloudSyncUserId===userId&&cloudSyncRevision===revision){
    cloudSyncPending=false;
    cloudSyncRetryDelay=5000;
    clearCloudSyncPending(userId);
    updateCloudStatus("synced","CLOUD SYNCED","Your latest changes are saved in the cloud.");
    toast("Cloud sync complete. Changes were checked against the last shared version.");
  }
}
window.addEventListener("online",()=>{
  if(cloudSyncUserId)scheduleCloudSync();
});
window.addEventListener("offline",()=>{
  if(cloudSyncUserId)updateCloudStatus("offline",cloudSyncPending?"OFFLINE · SAVED LOCALLY":"OFFLINE",cloudSyncPending?"Your changes remain on this device and will sync when internet returns.":"Cloud access is unavailable until internet returns.");
});
function persist(){try{saveData(data);render();}catch(e){toast(e.message,true);}}
function toast(msg,error=false){notice.textContent=msg;notice.className="notice show"+(error?" error":"");setTimeout(()=>notice.classList.remove("show"),4200);}
function setTheme(){document.body.classList.toggle("light",data.settings.theme==="light");}
function nav(){ const picker=$("#account-switcher"); if(picker){picker.innerHTML=listAccounts(data).map(a=>`<option value="${esc(a.id)}" ${a.id===data._activeAccountId?"selected":""}>${esc(a.name)}</option>`).join("");} $$("#nav button").forEach(b=>b.classList.toggle("active",b.dataset.view===view)); $("#page-title").textContent=({dashboard:"Dashboard",calculator:"Risk calculator",journal:"Trade journal",planner:"Trade planner",calendar:"Calendar",analytics:"Analytics",settings:"Settings",backup:"Backup & restore"})[view]; }
function stat(label,value,sub="",tone=""){return `<div class="card"><div class="stat-label">${label}</div><div class="stat-value ${tone}">${value}</div><div class="stat-sub">${sub}</div></div>`;}
function chartBars(items){if(!items.length)return `<div class="empty"><strong>No performance data yet</strong>Close and record trades to populate this chart.</div>`;let max=Math.max(1,...items.map(x=>Math.abs(x.value)));return `<div class="chart">${items.map(x=>`<div class="bar-wrap"><div class="bar ${x.value<0?"neg":""}" title="${esc(x.label)}: ${x.value.toFixed(2)}" style="height:${Math.max(2,Math.abs(x.value)/max*145)}px"></div><div class="bar-label">${esc(x.label)}</div></div>`).join("")}</div>`;}
function summary(trades){const c=closed(trades),wins=c.filter(t=>Number(t.pnl)>0),loss=c.filter(t=>Number(t.pnl)<0),grossP=sum(wins,t=>t.pnl),grossL=sum(loss,t=>Math.abs(Number(t.pnl))),net=sum(c,t=>t.pnl);return {c,wins,loss,grossP,grossL,net,winRate:c.length?wins.length/c.length*100:0,avg:c.length?net/c.length:0,pf:grossL?grossP/grossL:null};}
function accountPanel(){
const a=accountSummary(data.settings,data.trades);
if(!a)return `<div class="card account-setup"><div class="section-head"><div><h2>Account balance tracker</h2><p>Enter your balance before tracking trades. Closed-trade P&amp;L will update it automatically.</p></div></div><div class="form-layout account-form"><label>Starting account balance (${esc(data.settings.currency)})<input id="account-starting-balance" type="number" min="0" step="any" placeholder="e.g. 500"></label><label>Tracking start date<input id="account-start-date" type="date" value="${new Date().toISOString().slice(0,10)}"></label></div><button class="btn primary" id="save-account-baseline" style="margin-top:12px">Save starting balance</button><p class="tiny">Choose the balance and date from which you want growth tracked. Older trades before this date will not change this starting balance.</p></div>`;
const tone=a.net>=0?"positive":"negative";
return `<div class="card account-panel"><div class="section-head"><div><div class="eyebrow">ACCOUNT PERFORMANCE</div><h2>Account balance tracker</h2><p>Starting ${money(a.startingBalance,data.settings.currency)} on ${esc(a.startDate)} · ${a.tradeCount} closed trades counted</p></div><button class="btn small" id="edit-account-baseline">Edit starting balance</button></div><div class="grid stats account-stats">${stat("STARTING BALANCE",money(a.startingBalance,data.settings.currency),"Baseline balance")}${stat("CURRENT BALANCE",money(a.currentBalance,data.settings.currency),"Starting balance + closed-trade P&L")}${stat("NET TRADING P&L",(a.net>0?"+":"")+money(a.net,data.settings.currency),"Since tracking began",tone)}${stat("ACCOUNT GROWTH",`${a.growthPct>=0?"+":""}${a.growthPct.toFixed(2)}%`,"Based on starting balance",tone)}</div><div class="metric-row"><span>Closed trades included</span><strong>${a.tradeCount}</strong></div><div class="account-history"><h3>Balance progression</h3>${chartBars(a.history)}</div><p class="tiny">Balance is calculated from your starting balance plus the actual net realized P&amp;L entered for closed trades. Enter the result after commissions and swaps. Editing or deleting a trade automatically recalculates it.</p></div>`;
}
function dashboardSource(){const now=new Date(),start=new Date(now);if(dashboardRange==='today')start.setHours(0,0,0,0);else if(dashboardRange==='week'){start.setDate(now.getDate()-((now.getDay()+6)%7));start.setHours(0,0,0,0);}else if(dashboardRange==='month')start.setDate(1);else if(dashboardRange==='lastMonth'){start.setMonth(now.getMonth()-1,1);const end=new Date(now.getFullYear(),now.getMonth(),1);return data.trades.filter(t=>{const d=new Date(t.exitDate||t.entryDate||0);return d>=start&&d<end&&(!dashboardInstrument||t.symbol===dashboardInstrument)&&(!dashboardStrategy||t.strategy===dashboardStrategy);});}return data.trades.filter(t=>{const d=new Date(t.exitDate||t.entryDate||0);const dateOk=dashboardRange==='all'||(dashboardRange==='custom'?(!dashboardFrom||d>=new Date(dashboardFrom+'T00:00:00'))&&(!dashboardTo||d<=new Date(dashboardTo+'T23:59:59')):d>=start);return dateOk&&(!dashboardInstrument||t.symbol===dashboardInstrument)&&(!dashboardStrategy||t.strategy===dashboardStrategy);});}
function dashboard(){const filtered=dashboardSource(),s=summary(filtered),open=filtered.filter(t=>t.status==="Open").length,planned=filtered.filter(t=>t.status==="Planned").length;
const byMonth={};s.c.forEach(t=>{let k=(t.exitDate||t.entryDate||"").slice(0,7);if(k)byMonth[k]=(byMonth[k]||0)+Number(t.pnl);});
const bars=Object.entries(byMonth).sort().slice(-8).map(([label,value])=>({label:label.slice(5),value}));const grouped=key=>{const o={};s.c.forEach(t=>{const k=t[key]||"Unspecified";o[k]=(o[k]||0)+Number(t.pnl);});return Object.entries(o).map(([label,value])=>({label,value}));};const outcomeBars=[{label:"Wins",value:s.wins.length},{label:"Losses",value:-s.loss.length},{label:"Break-even",value:s.c.length-s.wins.length-s.loss.length}];
return `${accountPanel()}<div class="toolbar dash-filters"><label>Performance period<select id="dashboard-range"><option value="today" ${dashboardRange==='today'?'selected':''}>Today</option><option value="week" ${dashboardRange==='week'?'selected':''}>This week</option><option value="month" ${dashboardRange==='month'?'selected':''}>This month</option><option value="lastMonth" ${dashboardRange==='lastMonth'?'selected':''}>Last month</option><option value="all" ${dashboardRange==='all'?'selected':''}>All time</option><option value="custom" ${dashboardRange==='custom'?'selected':''}>Custom dates</option></select></label>${dashboardRange==='custom'?`<label>From<input id="dashboard-from" type="date" value="${dashboardFrom}"></label><label>To<input id="dashboard-to" type="date" value="${dashboardTo}"></label>`:''}<label>Instrument<select id="dashboard-instrument"><option value="">All instruments</option>${[...new Set(data.trades.map(t=>t.symbol).filter(Boolean))].map(x=>`<option ${dashboardInstrument===x?'selected':''}>${esc(x)}</option>`).join('')}</select></label><label>Strategy<select id="dashboard-strategy"><option value="">All strategies</option>${[...new Set(data.trades.map(t=>t.strategy).filter(Boolean))].map(x=>`<option ${dashboardStrategy===x?'selected':''}>${esc(x)}</option>`).join('')}</select></label></div><div class="grid stats">${stat("TOTAL TRADES",filtered.length,"Selected period")}${stat("OPEN POSITIONS",open,"Not counted as realized P&L","blue")}${stat("WIN RATE",pct(s.winRate),`${s.wins.length} wins · ${s.loss.length} losses`)}${stat("REALIZED NET P&L",money(s.net,data.settings.currency),`${s.c.length} closed trades`,s.net>=0?"positive":"negative")}${stat("GROSS PROFIT",money(s.grossP,data.settings.currency),"Winning trades only","positive")}${stat("GROSS LOSS",money(-s.grossL,data.settings.currency),"Absolute losing results","negative")}${stat("PROFIT FACTOR",s.pf==null?"—":s.pf.toFixed(2),s.pf==null?"No gross losses recorded":"Gross profit ÷ gross loss")}${stat("PLANNED TRADES",planned,"Saved trade ideas","amber")}</div>
<div class="grid two-col"><div class="card"><div class="section-head"><div><h2>Realized P&L trend</h2><p>Monthly totals from closed trades only</p></div></div>${chartBars(bars)}</div><div class="card"><div class="section-head"><div><h2>Performance snapshot</h2><p>Based on saved closed trades</p></div></div><div class="metric-row"><span>Average P&L / closed trade</span><strong class="${s.avg>=0?"positive":"negative"}">${money(s.avg,data.settings.currency)}</strong></div><div class="metric-row"><span>Average winning trade</span><strong class="positive">${s.wins.length?money(sum(s.wins,t=>t.pnl)/s.wins.length,data.settings.currency):"—"}</strong></div><div class="metric-row"><span>Average losing trade</span><strong class="negative">${s.loss.length?money(-s.grossL/s.loss.length,data.settings.currency):"—"}</strong></div><div class="metric-row"><span>Largest winner</span><strong class="positive">${s.wins.length?money(Math.max(...s.wins.map(t=>Number(t.pnl))),data.settings.currency):"—"}</strong></div><div class="metric-row"><span>Largest loser</span><strong class="negative">${s.loss.length?money(Math.min(...s.loss.map(t=>Number(t.pnl))),data.settings.currency):"—"}</strong></div><div class="metric-row"><span>Win / loss / breakeven</span><strong>${s.wins.length} / ${s.loss.length} / ${s.c.length-s.wins.length-s.loss.length}</strong></div></div></div><div class="grid two-col" style="margin-top:16px"><div class="card"><h2>Wins versus losses</h2>${chartBars(outcomeBars)}</div><div class="card"><h2>Realized P&L by instrument</h2>${chartBars(grouped("symbol"))}</div><div class="card"><h2>Realized P&L by strategy</h2>${chartBars(grouped("strategy"))}</div></div>
<div class="section-head"><div><h2>Recent trades</h2><p>Your latest journal activity</p></div><button class="btn primary" data-action="add-trade">＋ Add trade</button></div>${tradeTable(data.trades.slice().sort((a,b)=>(b.entryDate||"").localeCompare(a.entryDate||"")).slice(0,5))}`;
}
function tradeTable(trades){if(!trades.length)return `<div class="empty"><strong>Your journal starts here</strong>Add your first trade to see your personal trading history and performance.</div>`;return `<div class="table-wrap"><table><thead><tr><th>INSTRUMENT</th><th>DATE</th><th>TYPE</th><th>STATUS</th><th>LOT</th><th>REALIZED P&L</th><th>ACTIONS</th></tr></thead><tbody>${trades.map(t=>`<tr><td><strong>${esc(t.symbol)}</strong></td><td>${esc(dateOnly(t.entryDate))}</td><td>${esc(t.direction)}</td><td><span class="tag">${esc(t.status)}</span></td><td>${t.lots??"—"}</td><td class="${Number(t.pnl)>0?"positive":Number(t.pnl)<0?"negative":""}">${t.status==="Closed"&&t.pnl!==""&&t.pnl!=null?money(t.pnl,data.settings.currency):"—"}</td><td><button class="btn small" data-action="edit-trade" data-id="${t.id}">Edit</button> ${t.screenshotId?`<button class="btn small" data-action="view-image" data-id="${t.id}">Chart</button> `:""}<button class="btn small" data-action="duplicate-trade" data-id="${t.id}">Duplicate</button> <button class="btn small danger" data-action="delete-trade" data-id="${t.id}">Delete</button></td></tr>`).join("")}</tbody></table></div>`;}
function calculator(){const p=profile("XAUUSD")||data.profiles[0]||{contractSize:100,minLot:.01,lotStep:.01,costPerLot:0};return `<div class="calc-heading"><div><div class="eyebrow">GOLD · PRE-TRADE RISK TOOL</div><h2 id="calc-title">XAUUSD risk calculator</h2><p>Know your estimated risk before placing the trade.</p></div><span class="local-pill">BEGINNER FRIENDLY</span></div><div class="tabs"><button class="tab ${calcMode==='lots'?'active':''}" data-mode="lots">Risk by lot size</button><button class="tab ${calcMode==='risk'?'active':''}" data-mode="risk">Lot size by risk</button></div><div class="gold-calc-layout"><section class="card calc-setup"><div class="section-head"><div><h2>Trade setup</h2><p>Change the values to update your results instantly.</p></div></div><div class="calc-input-grid" style="margin-bottom:18px"><label>Instrument<select id="calc-symbol">${data.profiles.map(x=>`<option value="${esc(x.symbol)}" ${x.symbol==='XAUUSD'?'selected':''}>${esc(x.symbol)} · ${esc(x.name||x.category||'Instrument')}</option>`).join('')}</select></label><label>Account currency<input value="${esc(data.settings.currency)}" disabled></label></div><div class="calc-direction-label">Trade direction</div><div class="direction-toggle"><button type="button" class="direction-btn active" data-direction="Buy">↗ Buy / Long</button><button type="button" class="direction-btn" data-direction="Sell">↘ Sell / Short</button></div><input type="hidden" id="calc-direction" value="Buy"><div class="calc-input-grid"><label>Account balance (${esc(data.settings.currency)})<input id="calc-balance" type="number" min="0" step="any" value="${accountSummary(data.settings,data.trades)?.currentBalance ?? 1000}"></label><label>Risk per trade (%)<input id="calc-risk" type="number" min="0.01" max="100" step="any" value="${Number(data.settings.riskLimit)||1}"></label><label>Entry price<input id="calc-entry" type="number" step="any" value="2650" placeholder="e.g. 2650"></label><label>Stop-loss price<input id="calc-stop" type="number" step="any" value="2645" placeholder="e.g. 2645"></label><label>Take-profit price<input id="calc-target" type="number" step="any" value="2660" placeholder="Optional"></label><label>${calcMode==='lots'?'Lot size to compare':'Maximum lot size'}<input id="calc-lots" type="number" min="0.01" step="0.01" value="0.10"></label></div><div class="calc-simple-note">Uses the selected instrument profile saved in Settings. The default XAUUSD example is 100 troy ounces per 1.00 lot. Verify your broker's actual specifications. Costs are included only when configured.</div><div class="toolbar calc-actions"><button class="btn primary" id="calculate">Recalculate</button><button class="btn" id="send-planner">Use in trade planner</button></div></section><section class="calc-results"><div id="calc-output"><div class="empty">Your risk estimate will appear here.</div></div></section></div>`;}

function planner(){return `<div class="section-head"><div><h2>Pre-trade plans</h2><p>Document the setup and risk before entering the market.</p></div><button class="btn primary" data-action="new-plan">＋ New plan</button></div>${data.plans.length?`<div class="grid two-col">${data.plans.map(p=>`<div class="card"><div class="section-head"><div><h2>${esc(p.symbol)} · ${esc(p.direction)}</h2><p>${esc(p.date||"No planned date")} · <span class="tag">${esc(p.status||"Planned")}</span></p></div><strong class="${Number(p.risk)>0?"amber":""}">${p.risk?money(p.risk,data.settings.currency):"—"} risk</strong></div><div class="metric-row"><span>Entry / SL / TP</span><strong>${p.entry||"—"} / ${p.stop||"—"} / ${p.target||"—"}</strong></div><div class="metric-row"><span>Lot size</span><strong>${p.lots||"—"}</strong></div><p class="tiny">${esc(p.reason||p.notes||"No setup notes added.")}</p><div class="toolbar"><button class="btn small" data-action="edit-plan" data-id="${p.id}">Edit</button><button class="btn small" data-action="duplicate-plan" data-id="${p.id}">Duplicate</button><button class="btn small primary" data-action="plan-journal" data-id="${p.id}">Move to journal</button><button class="btn small danger" data-action="delete-plan" data-id="${p.id}">Delete</button></div></div>`).join("")}</div>`:`<div class="empty"><strong>No plans yet</strong>Create a plan before your next trade. You can transfer it into the journal when taken.</div>`}`;}
function calendar(){const y=calendarMonth.getFullYear(),m=calendarMonth.getMonth(),first=new Date(y,m,1),days=new Date(y,m+1,0).getDate(),offset=(first.getDay()+6)%7;const daily=dailyResults(data.trades),by=Object.fromEntries(Object.entries(daily).map(([k,v])=>[k,v.pnl]));const cells=Array(offset).fill(`<div></div>`);for(let d=1;d<=days;d++){const k=`${y}-${String(m+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`,v=by[k];cells.push(`<button class="day ${selectedDay===k?"selected":""}" data-day="${k}"><div class="date">${d}</div>${v!==undefined?`<div class="day-pnl ${v>0?"positive":v<0?"negative":""}">${money(v,data.settings.currency)}</div>`:""}</button>`);}const chosen=selectedDay||`${y}-${String(m+1).padStart(2,"0")}-01`;const dayTrades=closed(data.trades).filter(t=>dateOnly(t.exitDate)===chosen);const dayValues=Object.values(by);const best=dayValues.length?Math.max(...dayValues):null,worst=dayValues.length?Math.min(...dayValues):null;const winningDays=dayValues.filter(v=>v>0).length,losingDays=dayValues.filter(v=>v<0).length;return `<div class="grid stats">${stat("BEST DAY",best==null?"—":money(best,data.settings.currency),"Daily realized P&L","positive")}${stat("WORST DAY",worst==null?"—":money(worst,data.settings.currency),"Daily realized P&L","negative")}${stat("WINNING DAYS",winningDays,"Days with positive net P&L")}${stat("LOSING DAYS",losingDays,"Days with negative net P&L")}</div><div class="section-head"><div><h2>${calendarMonth.toLocaleString(undefined,{month:"long",year:"numeric"})}</h2><p>Daily P&L uses the closing date for closed trades.</p></div><div class="toolbar"><button class="btn" id="prev-month">←</button><button class="btn" id="today-month">Today</button><button class="btn" id="next-month">→</button></div></div><div class="calendar-grid">${["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(x=>`<div class="day-head">${x}</div>`).join("")}${cells.join("")}</div><div class="section-head"><div><h2>${chosen} · Day detail</h2><p>${dayTrades.length} closed trades</p></div><strong>${money(sum(dayTrades,t=>t.pnl),data.settings.currency)}</strong></div>${tradeTable(dayTrades)}`;}
function analytics(){const filtered=data.trades.filter(t=>t.status!=="Closed"||((!analyticsFrom||String(t.exitDate||"")>=analyticsFrom)&&(!analyticsTo||String(t.exitDate||"")<=analyticsTo+"T23:59")));const a=analyze(filtered),groups=(items)=>items.map(x=>({label:x.label,value:x.net}));const cumulative=[...a.closed].sort((x,y)=>(x.exitDate||x.entryDate||'').localeCompare(y.exitDate||y.entryDate||'')).reduce((acc,t)=>{acc.push({label:(t.exitDate||t.entryDate||'').slice(5,10),value:(acc.at(-1)?.value||0)+Number(t.pnl)});return acc;},[]);const groupTable=items=>items.length?`<div class="table-wrap"><table><thead><tr><th>GROUP</th><th>TRADES</th><th>NET P&L</th><th>WIN RATE</th></tr></thead><tbody>${items.map(x=>`<tr><td>${esc(x.label)}</td><td>${x.count}</td><td class="${x.net>=0?'positive':'negative'}">${money(x.net,data.settings.currency)}</td><td>${x.winRate.toFixed(1)}%</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No closed trades to analyze yet.</div>';return `<div class="toolbar dash-filters"><label>From<input id="analytics-from" type="date" value="${analyticsFrom}"></label><label>To<input id="analytics-to" type="date" value="${analyticsTo}"></label></div><div class="grid stats">${stat('CLOSED TRADES',a.closed.length,'Realized records')}${stat('WIN RATE',pct(a.winRate),'Winners ÷ closed trades')}${stat('NET REALIZED P&L',money(a.net,data.settings.currency),'Actual P&L entries',a.net>=0?'positive':'negative')}${stat('PROFIT FACTOR',a.profitFactor==null?'Not calculable':a.profitFactor.toFixed(2),'Gross profit ÷ gross loss')}${stat('AVERAGE WIN',a.wins.length?money(a.grossProfit/a.wins.length,data.settings.currency):'—','Per winning trade','positive')}${stat('AVERAGE LOSS',a.losses.length?money(-a.grossLoss/a.losses.length,data.settings.currency):'—','Per losing trade','negative')}${stat('CURRENT STREAK',a.streak===0?'—':`${Math.abs(a.streak)} ${a.streak>0?'wins':'losses'}`,'Chronological closed trades')}${stat('BREAK-EVEN',a.closed.length-a.wins.length-a.losses.length,'No positive or negative result')}</div><div class="grid two-col"><div class="card"><h2>Cumulative realized P&L</h2>${chartBars(cumulative)}</div><div class="card"><h2>P&L by instrument</h2>${chartBars(groups(a.byInstrument))}</div><div class="card"><h2>Performance by strategy</h2>${groupTable(a.byStrategy)}</div><div class="card"><h2>Performance by trading session</h2>${groupTable(a.bySession)}</div><div class="card"><h2>Performance by emotion before trade</h2>${groupTable(a.byEmotion)}</div><div class="card"><h2>Performance by day of week</h2>${groupTable(a.byWeekday)}</div><div class="card"><h2>Rule-following review</h2>${groupTable((()=>{const obj={};a.closed.forEach(t=>{const k=t.followed||'Not assessed';obj[k]??={label:k,count:0,net:0,wins:0};obj[k].count++;obj[k].net+=Number(t.pnl);if(Number(t.pnl)>0)obj[k].wins++;});return Object.values(obj).map(x=>({...x,winRate:x.wins/x.count*100}));})())}</div></div><div class="card" style="margin-top:16px"><h2>How to interpret this review</h2><p class="tiny">These are descriptive patterns in your recorded trades, not proof that an emotion, strategy or session caused an outcome. Profit factor is gross winning P&L divided by the absolute value of gross losing P&L. It is not calculable when gross losses are zero. Open trades are excluded from realized performance.</p></div>`;}
function subscriptionPanel(){
  const sub=subscriptionState;
  if(guestMode)return '<div class="card" style="margin-bottom:16px"><div class="section-head"><div><div class="eyebrow">FREE ACCESS</div><h2>Guest mode</h2><p>You are using TradeLedger for free without signing in.</p></div><span class="badge">Free</span></div><p class="tiny">Your journal and screenshots are saved on this device only. Export regular backups if you want to move your records to another device.</p></div>';
  const statusLabel=sub.status==="free"?"Free plan":sub.status==="active"?"Active":sub.status==="trialing"?"Trial":" "+sub.status.replaceAll("_"," ");
  const period=sub.periodEnd?new Date(sub.periodEnd):null;
  const periodText=period&&!Number.isNaN(period.getTime())?period.toLocaleDateString():"Not set";
  return `<div class="card" style="margin-bottom:16px"><div class="section-head"><div><div class="eyebrow">ACCOUNT PLAN</div><h2>Subscription</h2><p>${sub.loading?"Checking your plan…":sub.error?esc(sub.error):sub.plan==="free"?"You are currently using TradeLedger Free.":"Your subscription status is shown below."}</p></div><span class="badge">${sub.loading?"Checking":esc(statusLabel)}</span></div>${!sub.loading&&!sub.error&&sub.plan==="pro"?`<div class="metric-row"><span>Billing period ends</span><strong>${esc(periodText)}</strong></div><div class="metric-row"><span>Cancellation at period end</span><strong>${sub.cancelAtPeriodEnd?"Yes":"No"}</strong></div>`:""}<p class="tiny">Billing is not connected yet. No payment will be taken, and no features or account limits are being changed.</p></div>`;
}
function settings(){return `${subscriptionPanel()}<div class="card" id="account-management" style="margin-bottom:16px"><h2>Trading accounts</h2><p class="tiny">Deleting an account permanently removes its trades, plans, settings and cloud copy. Export a backup first if you may need it later.</p>${listAccounts(data).map(a=>`<div class="metric-row"><span><strong>${esc(a.name)}</strong>${a.id===data._activeAccountId?` <span class="tag">Active</span>`:""}</span><button class="btn small danger" data-action="delete-account" data-id="${esc(a.id)}" ${listAccounts(data).length<=1?"disabled":""}>Delete account</button></div>`).join("")}</div><div class="grid two-col"><div class="card"><h2>Preferences</h2><div class="form-layout" style="margin-top:15px"><label>Theme<select id="setting-theme"><option value="dark" ${data.settings.theme==="dark"?"selected":""}>Dark</option><option value="light" ${data.settings.theme==="light"?"selected":""}>Light</option></select></label><label>Account currency<input id="setting-currency" maxlength="3" value="${esc(data.settings.currency)}"></label><label>Default risk limit %<input id="setting-risk" type="number" min=".01" max="100" step="any" value="${data.settings.riskLimit}"></label></div><button class="btn primary" id="save-settings" style="margin-top:15px">Save preferences</button></div><div class="card"><h2>Instrument profiles</h2><p class="tiny">Profiles are editable. The default XAUUSD profile is an example only.</p><div id="profiles">${data.profiles.map(p=>`<div class="metric-row"><span><strong>${esc(p.symbol)}</strong> · ${esc(p.name||"")}</span><button class="btn small" data-action="edit-profile" data-id="${esc(p.symbol)}">Edit</button></div>`).join("")}</div><button class="btn" id="add-profile" style="margin-top:12px">＋ Add instrument</button></div></div><div class="warning" style="margin-top:16px">No broker connection or live market data is used. Do not assume these example settings match Exness or another broker. Verify contract size, minimum lot, lot step, tick size/value and trading costs in your own account.</div>`;}
function backup(){return `${guestMode?"":""}<div class="card" style="margin-bottom:16px;${guestMode?"display:none":""}"><h2>Cloud migration</h2><p class="tiny">First review the accounts on this device and in your private cloud. Upload is a separate action and never replaces existing cloud records.</p><div class="toolbar"><button class="btn" id="cloud-check">Compare local and cloud data</button><button class="btn" id="cloud-restore">Restore cloud-only accounts</button><button class="btn" id="cloud-conflict-review">Review sync conflicts</button><button class="btn primary" id="cloud-migrate">Review and upload local accounts</button></div><div id="cloud-check-result" class="tiny" role="status" style="margin-top:12px">Not checked yet.</div><div id="cloud-conflict-panel" style="margin-top:12px"></div><p class="tiny">Account records and trading data will be copied. Linked chart screenshots are copied to your private cloud storage during automatic sync.</p></div><div class="grid two-col"><div class="card"><h2>JSON backup</h2><p class="tiny">Includes settings, instrument profiles, plans, journal trades and supported chart screenshots. Keep the downloaded file somewhere safe.</p><div class="toolbar"><button class="btn primary" id="export-json">Export JSON</button><label class="btn">Import JSON<input id="import-json" type="file" accept=".json,application/json" hidden></label></div></div><div class="card"><h2>CSV spreadsheet</h2><p class="tiny">Export trades for Excel, or import a compatible CSV. Import adds records; it does not silently replace your journal.</p><div class="toolbar"><button class="btn primary" id="export-csv">Export trades CSV</button><button class="btn" id="sample-csv">Download template</button><label class="btn">Import CSV<input id="import-csv" type="file" accept=".csv,text/csv" hidden></label></div></div></div><div class="card" style="margin-top:16px"><h2>Local data controls</h2><p class="tiny">Your journal is saved locally first and synchronized to your private cloud account when signed in and online. Clearing browser data can remove this device's local copy. Keep regular JSON backups.</p><button class="btn danger" id="reset-data">Erase all local data</button></div>`;}
function render(){setTheme();nav();root.innerHTML=({dashboard,calculator,journal:()=>`<div class="section-head"><div><h2>All trades</h2><p>Search, filter, edit and review your trading history.</p></div><button class="btn primary" data-action="add-trade">＋ Add trade</button></div><div class="toolbar" style="margin-bottom:13px"><input id="trade-search" class="field" style="max-width:230px" placeholder="Search symbol or notes"><select id="filter-status" class="field"><option value="">All statuses</option>${["Planned","Open","Closed","Cancelled"].map(x=>`<option>${x}</option>`).join("")}</select><select id="filter-direction" class="field"><option value="">All directions</option><option>Buy</option><option>Sell</option></select><select id="filter-strategy" class="field"><option value="">All strategies</option>${[...new Set(data.trades.map(t=>t.strategy).filter(Boolean))].map(x=>`<option>${esc(x)}</option>`).join("")}</select></div><div id="journal-table">${tradeTable(data.trades)}</div>`,planner,calendar,analytics,settings,backup})[view]();if(view==="calculator")runCalc();bindViewControls(); }
function openTrade(t={}){const f=$("#trade-form");f.reset();Object.entries(t).forEach(([k,v])=>{if(f.elements[k]&&f.elements[k].type!=="file")f.elements[k].value=v??"";});f.elements.id.value=t.id||"";f.elements.entryDate.value=t.entryDate||new Date().toISOString().slice(0,16);if(!t.id&&f.elements.balance)f.elements.balance.value=accountSummary(data.settings,data.trades)?.currentBalance??"";$("#trade-dialog-title").textContent=t.id?"Edit trade":"Add trade";$("#trade-dialog").showModal();}
function openPlan(p={}){if(!p.id)p={...newPlan(),...p};const f=$("#plan-form");f.reset();Object.entries(p).forEach(([k,v])=>{if(f.elements[k])f.elements[k].value=v??"";});f.elements.id.value=p.id||"";f.elements.date.value=p.date||new Date().toISOString().slice(0,10);$("#plan-dialog-title").textContent=p.id?"Edit trade plan":"New trade plan";$("#plan-dialog").showModal();}
function runCalc(){const g=id=>$("#"+id)?.value;const p=profile(g("calc-symbol")||"XAUUSD");if(!p){$("#calc-output").innerHTML="<div class=\"warning\">Create and configure an instrument profile in Settings before calculating this symbol.</div>";return;}if(String(p.quoteCurrency||"").toUpperCase()!==String(data.settings.currency||"USD").toUpperCase()){$("#calc-output").innerHTML=`<div class="warning">This profile is quoted in ${esc(p.quoteCurrency||"an unknown currency")}, but your account currency is ${esc(data.settings.currency)}. TradeLedger does not automatically convert currencies. Update your account/profile settings or do not rely on this estimate.</div>`;return;}const title=$("#calc-title");if(title)title.textContent=(g("calc-symbol")||"XAUUSD")+" risk calculator";const entry=num(g("calc-entry")),stop=num(g("calc-stop")),target=g("calc-target")===""?null:num(g("calc-target")),lots=num(g("calc-lots")),balance=num(g("calc-balance")),risk=num(g("calc-risk")),direction=g("calc-direction"),currency=data.settings.currency||"USD";const errors=validateTrade({direction,entry,stop,target,contractSize:p.contractSize,lotStep:p.lotStep,minLot:p.minLot,balance,riskPct:risk});if(errors.length){$("#calc-output").innerHTML=`<div class="warning">${errors.map(esc).join("<br>")}</div>`;return;}const budget=balance*risk/100;let selected=lots,raw=null,lotResult=null;if(calcMode==='risk'){lotResult=lotByRisk({balance,riskPct:risk,entry,stop,target,contractSize:p.contractSize,costPerLot:p.costPerLot||0,fixedCosts:p.fixedCosts||0,minLot:p.minLot,lotStep:p.lotStep,maxLot:Math.min(p.maxLot||100,(lots>0?lots:Infinity))});selected=lotResult.lot;raw=lotResult.raw;if(!selected){$("#calc-output").innerHTML=`<div class="warning">${esc(lotResult.reason||'No valid lot size fits this risk budget.')}</div><div class="card"><div class="metric-row"><span>Risk budget</span><strong>${money(budget,currency)}</strong></div><div class="metric-row"><span>Raw lot size</span><strong>${raw?raw.toFixed(4):'—'}</strong></div></div>`;return;}}else if(!(lots>0)){ $("#calc-output").innerHTML='<div class="warning">Enter a lot size greater than zero.</div>';return; }else if(lots<p.minLot-1e-9||lots>(p.maxLot||Infinity)+1e-9||Math.abs(lots/p.lotStep-Math.round(lots/p.lotStep))>1e-7){$("#calc-output").innerHTML=`<div class="warning">The lot size must be between ${p.minLot} and ${p.maxLot||'the broker maximum'} and follow your saved lot step of ${p.lotStep}. Update the profile in Settings if these are not your broker's values.</div>`;return;}const result=estimate({entry,stop,target,contractSize:p.contractSize,lots:selected,costPerLot:p.costPerLot||0,fixedCosts:p.fixedCosts||0});const loss=result.netLoss,profit=result.netReward,actualRisk=balance>0?loss/balance*100:0,over=balance>0&&loss>budget+1e-8,rr=result.rr;const lossText=money(loss,currency),profitText=profit==null?'—':money(profit,currency);const tableLots=calcMode==='lots'?[.01,.02,.05,.10,.20,.50,1,selected].filter((v,i,a)=>a.indexOf(v)===i&&v>=(p.minLot||.01)&&v<=(p.maxLot||100)&&Math.abs(v/(p.lotStep||.01)-Math.round(v/(p.lotStep||.01)))<1e-7).sort((a,b)=>a-b):[selected];$("#calc-output").innerHTML=`<div class="calc-loss-card"><div class="stat-label">${calcMode==='risk'?'SUGGESTED LOT SIZE':'ESTIMATED LOSS IF STOP IS HIT'}</div><div class="calc-loss-value">${calcMode==='risk'?selected.toFixed(2)+' lots':lossText}</div><div class="calc-risk-line"><span>${actualRisk.toFixed(2)}% of account · ${calcMode==='risk'?'Rounded down to valid lot step':'Selected lot size: '+selected}</span><span class="risk-status ${over?'over':'within'}">${over?'Above risk budget':'Within risk budget'}</span></div><div class="risk-track"><span style="width:${Math.min(100,actualRisk/Math.max(risk,actualRisk,1)*100)}%"></span></div><div class="tiny">Estimate only. Slippage, gaps, spread and execution can change the final result.</div></div><div class="calc-stat-grid"><div class="card"><div class="stat-label">Stop distance</div><div class="calc-stat-value">${result.distance.toFixed(2)}</div><div class="tiny">Price difference</div></div><div class="card"><div class="stat-label">Risk / reward</div><div class="calc-stat-value">${rr==null?'—':'1:'+rr.toFixed(2)}</div><div class="tiny">Entry to SL / TP, net of configured costs</div></div><div class="card"><div class="stat-label">Potential loss</div><div class="calc-stat-value negative">−${lossText}</div><div class="tiny">Including configured costs</div></div><div class="card"><div class="stat-label">Potential profit</div><div class="calc-stat-value positive">${profit==null?'—':'+'+profitText}</div><div class="tiny">After configured costs</div></div></div><div class="card calc-budget-card"><h2>${calcMode==='risk'?'Lot-size calculation':'Risk budget'}</h2><div class="metric-row"><span>Risk budget</span><strong>${money(budget,currency)}</strong></div>${calcMode==='risk'?`<div class="metric-row"><span>Raw lot size</span><strong>${raw.toFixed(4)}</strong></div><div class="metric-row"><span>Suggested valid lot size</span><strong>${selected.toFixed(2)}</strong></div><div class="metric-row"><span>Remaining risk budget</span><strong>${money(Math.max(0,budget-loss),currency)}</strong></div>`:`<div class="metric-row"><span>Estimated loss at selected lot</span><strong class="${over?'negative':'positive'}">${lossText}</strong></div><div class="metric-row"><span>Difference from budget</span><strong class="${over?'negative':'positive'}">${money(Math.abs(budget-loss),currency)} ${over?'over':'under'} budget</strong></div>`}</div><div class="card"><h2>Risk by lot size</h2><p class="tiny">Illustrative comparison using the configured XAUUSD profile.</p><div class="table-wrap"><table><thead><tr><th>LOT</th><th>EST. LOSS</th><th>ACCOUNT RISK</th><th>STATUS</th></tr></thead><tbody>${tableLots.map(l=>{const r=estimate({entry,stop,target,contractSize:p.contractSize,lots:l,costPerLot:p.costPerLot||0,fixedCosts:p.fixedCosts||0});const pctRisk=r.netLoss/balance*100;return `<tr><td>${l.toFixed(2)}</td><td class="negative">${money(r.netLoss,currency)}</td><td>${pctRisk.toFixed(2)}%</td><td>${r.netLoss>budget?'Above budget':'Within budget'}</td></tr>`;}).join('')}</tbody></table></div><div class="toolbar" style="margin-top:12px"><button class="btn" id="copy-lot">Copy suggested lot size</button></div></div>`;$("#copy-lot")?.addEventListener('click',()=>{navigator.clipboard?.writeText(String(selected.toFixed(2)));toast('Suggested lot size copied.');});}
function filteredTrades(){let q=($("#trade-search")?.value||"").toLowerCase(),s=$("#filter-status")?.value||"",d=$("#filter-direction")?.value||"",st=$("#filter-strategy")?.value||"";return data.trades.filter(t=>(!q||`${t.symbol} ${t.notes||""}`.toLowerCase().includes(q))&&(!s||t.status===s)&&(!d||t.direction===d)&&(!st||t.strategy===st));}
function bind(){
  $("#sign-in")?.addEventListener("click",()=>showAuth());
  $("#nav").onclick=e=>{const b=e.target.closest("[data-view]");if(b){view=b.dataset.view;render();}};
  $("#theme-toggle").onclick=()=>{data.settings.theme=data.settings.theme==="light"?"dark":"light";persist();};
  $("#account-switcher")?.addEventListener("change",e=>{try{data=switchAccount(data,e.target.value);scheduleCloudSync();dashboardRange=data.settings.dashboardRange||"all";render();toast("Account switched. Its journal and analytics are now active.");}catch(err){toast(err.message,true);}});
  $("#add-account")?.addEventListener("click",()=>{const name=prompt("Name your new trading account (for example, Exness Demo):");if(name===null)return;try{data=createAccount(data,name);scheduleCloudSync();dashboardRange="all";dashboardFrom="";dashboardTo="";dashboardInstrument="";dashboardStrategy="";analyticsFrom="";analyticsTo="";view="dashboard";render();toast("New account created. It has a separate journal, balance, plans and analytics.");}catch(err){toast(err.message,true);}});
  root.onclick=e=>{const b=e.target.closest("button");if(!b)return;if(b.id==="calculate"){runCalc();return;}if(b.id==="send-planner"){const g=id=>$("#"+id)?.value;openPlan({symbol:g("calc-symbol")||"XAUUSD",direction:g("calc-direction"),entry:g("calc-entry"),stop:g("calc-stop"),target:g("calc-target"),lots:g("calc-lots")||""});return;}if(b.dataset.mode){calcMode=b.dataset.mode;render();}if(b.dataset.direction){$("#calc-direction").value=b.dataset.direction;$$('.direction-btn').forEach(x=>x.classList.toggle('active',x===b));runCalc();}if(b.dataset.action){const {action,id}=b.dataset;if(action==="add-trade")openTrade();if(action==="edit-trade")openTrade(data.trades.find(t=>t.id===id));if(action==="duplicate-trade"){const t=data.trades.find(t=>t.id===id);if(t)openTrade({...t,id:"",status:"Planned",pnl:"",exitDate:""});}if(action==="view-image")getImage(id).then(x=>{if(!x){toast("Screenshot was not found in local storage.",true);return;}const im=$("#trade-image-preview");im.src=URL.createObjectURL(x.blob);$("#image-dialog").showModal();}).catch(err=>toast(err.message,true));if(action==="delete-trade"&&confirm("Delete this trade permanently?")){const trade=data.trades.find(t=>t.id===id);if(trade?.screenshotId)try{markScreenshotForCloudDeletion(cloudSyncUserId,trade.screenshotId);}catch(err){toast(err.message,true);return;}data.trades=data.trades.filter(t=>t.id!==id);deleteImage(trade?.screenshotId||id).catch(()=>{});persist();toast("Trade deleted.");}if(action==="new-plan")openPlan();if(action==="edit-plan")openPlan(data.plans.find(p=>p.id===id));if(action==="duplicate-plan"){const p=data.plans.find(p=>p.id===id);if(p)openPlan({...p,id:"",date:new Date().toISOString().slice(0,10)});}if(action==="delete-plan"&&confirm("Delete this plan?")){data.plans=data.plans.filter(p=>p.id!==id);persist();}if(action==="plan-journal"){const p=data.plans.find(p=>p.id===id);if(p)openTrade({symbol:p.symbol,direction:p.direction,status:"Open",entry:p.entry,stop:p.stop,target:p.target,lots:p.lots,balance:p.balance,riskPct:p.riskPct,strategy:p.strategy,marketConditions:p.conditions,invalidates:p.invalidates,entryDate:new Date().toISOString().slice(0,16),reasonEntry:p.reason,notes:p.notes});}if(action==="edit-profile")editProfile(id);if(action==="delete-account"){(async()=>{const account=listAccounts(data).find(item=>String(item.id)===String(id));if(!account)return;const promptText=account.name==="Sync Test"?"Delete the temporary Sync Test account, including its cloud copy and all its records? Your other accounts will be kept.":"Permanently delete "+account.name+" and all its records?";if(!confirm(promptText))return;try{const snapshot=getAccountStoreSnapshot(data);const target=snapshot.accounts.find(item=>String(item.id)===String(id));if(!target)throw new Error("The selected account could not be found.");if(guestMode){data=removeAccount(data,id);view="dashboard";render();toast(account.name+" was deleted from this device. Other accounts were kept.");return;}const user=await getCurrentUser();if(!user?.id||user.id!==cloudSyncUserId)throw new Error("Your signed-in session could not be verified.");for(const trade of target.data.trades||[]){if(trade.screenshotId){const shared=snapshot.accounts.some(item=>String(item.id)!==String(id)&&(item.data.trades||[]).some(other=>String(other.screenshotId||"")===String(trade.screenshotId)));if(!shared)markScreenshotForCloudDeletion(user.id,trade.screenshotId);}}const {error}=await supabase.from("trading_accounts").delete().eq("id",String(id)).eq("user_id",user.id);if(error)throw error;const baseline=getCloudSyncBaseline();delete baseline[String(id)];setCloudSyncBaseline(baseline);data=removeAccount(data,id);scheduleCloudSync();view="dashboard";render();toast(account.name+" and its cloud copy were deleted. Other accounts were kept.");}catch(err){toast("Deletion failed: "+(err?.message||"Please try again.")+". Local records were kept.",true);}})();}}if(b.dataset.day){selectedDay=b.dataset.day;render();}};
  root.addEventListener("input",e=>{if(e.target.matches("#calc-balance,#calc-risk,#calc-entry,#calc-stop,#calc-target,#calc-lots,#calc-symbol"))runCalc();if(e.target.matches("#trade-search,#filter-status,#filter-direction,#filter-strategy")){const table=$("#journal-table");if(table)table.innerHTML=tradeTable(filteredTrades());}});
}
function bindViewControls(){
  if($("#calc-symbol"))$("#calc-symbol").onchange=runCalc;
  if($("#prev-month"))$("#prev-month").onclick=()=>{calendarMonth.setMonth(calendarMonth.getMonth()-1);render();};
  if($("#next-month"))$("#next-month").onclick=()=>{calendarMonth.setMonth(calendarMonth.getMonth()+1);render();};
  if($("#today-month"))$("#today-month").onclick=()=>{calendarMonth=new Date();selectedDay="";render();};
  if($("#dashboard-range"))$("#dashboard-range").onchange=e=>{dashboardRange=e.target.value;data.settings.dashboardRange=dashboardRange;saveData(data);render();};
  if($("#analytics-from"))$("#analytics-from").onchange=e=>{analyticsFrom=e.target.value;render();};if($("#analytics-to"))$("#analytics-to").onchange=e=>{analyticsTo=e.target.value;render();};
  if($("#dashboard-from"))$("#dashboard-from").onchange=e=>{dashboardFrom=e.target.value;render();};if($("#dashboard-to"))$("#dashboard-to").onchange=e=>{dashboardTo=e.target.value;render();};if($("#dashboard-instrument"))$("#dashboard-instrument").onchange=e=>{dashboardInstrument=e.target.value;render();};if($("#dashboard-strategy"))$("#dashboard-strategy").onchange=e=>{dashboardStrategy=e.target.value;render();};
  if($("#save-account-baseline"))$("#save-account-baseline").onclick=()=>{const balance=Number($("#account-starting-balance").value),date=$("#account-start-date").value;if(!$("#account-starting-balance").value.trim()||!Number.isFinite(balance)||balance<0||!date){toast("Enter a valid starting balance and tracking start date.",true);return;}data.settings.startingBalance=balance;data.settings.balanceStartDate=date;persist();toast("Starting balance saved. Closed trades will now update your account balance.");};
  if($("#edit-account-baseline"))$("#edit-account-baseline").onclick=()=>{const a=accountSummary(data.settings,data.trades);const balance=prompt("Starting account balance:",String(a?.startingBalance??""));if(balance===null)return;const date=prompt("Tracking start date (YYYY-MM-DD):",a?.startDate||new Date().toISOString().slice(0,10));if(date===null)return;const n=Number(balance);if(!String(balance).trim()||!Number.isFinite(n)||n<0||!/^\d{4}-\d{2}-\d{2}$/.test(date)){toast("Enter a valid starting balance and date.",true);return;}data.settings.startingBalance=n;data.settings.balanceStartDate=date;persist();toast("Account baseline updated.");};
  if($("#save-settings"))$("#save-settings").onclick=()=>{const currency=$("#setting-currency").value.trim().toUpperCase(),risk=Number($("#setting-risk").value);if(!/^[A-Z]{3}$/.test(currency)){toast("Account currency must be a 3-letter code, such as USD.",true);return;}if(!(risk>0&&risk<=100)){toast("Default risk limit must be greater than 0 and no more than 100%.",true);return;}data.settings.theme=$("#setting-theme").value;data.settings.currency=currency;data.settings.riskLimit=risk;persist();toast("Preferences saved.");};
  if($("#add-profile"))$("#add-profile").onclick=()=>editProfile(null);
  if($("#cloud-check"))$("#cloud-check").onclick=async()=>{
    const button=$("#cloud-check"),result=$("#cloud-check-result");
    button.disabled=true;button.textContent="Comparing…";result.textContent="Comparing the contents of your local accounts with your private cloud copies. This check does not change either copy…";
    try{
      const local=getAccountStoreSnapshot(data);
      const {data:cloudRows,error}=await supabase.from("trading_accounts").select("id,name,account_data,updated_at").eq("user_id",(await getCurrentUser()).id).order("updated_at",{ascending:false});
      if(error)throw error;
      const cloudById=new Map((cloudRows||[]).map(row=>[String(row.id),row]));
      const localIds=new Set(local.accounts.map(account=>String(account.id)));
      const matching=[],different=[],localOnly=[],cloudOnly=[];
      for(const account of local.accounts){
        const cloud=cloudById.get(String(account.id));
        if(!cloud){localOnly.push(account.name);continue;}
        if(stableJson(account.data)===stableJson(cloud.account_data))matching.push(account.name);
        else different.push(account.name);
      }
      for(const row of cloudRows||[])if(!localIds.has(String(row.id)))cloudOnly.push(row.name);
      const lines=[
        "Comparison complete: "+local.accounts.length+" local account(s), "+(cloudRows||[]).length+" cloud account(s).",
        matching.length?"Matching: "+matching.join(", ")+".":"",
        different.length?"Different contents: "+different.join(", ")+".":"",
        localOnly.length?"Only on this device: "+localOnly.join(", ")+".":"",
        cloudOnly.length?"Only in cloud: "+cloudOnly.join(", ")+".":"",
        !matching.length&&!different.length&&!localOnly.length&&!cloudOnly.length?"No accounts found in either location.":"",
        "No records were uploaded, overwritten, merged or deleted."
      ].filter(Boolean);
      result.textContent=lines.join(" ");
      button.textContent="Compare again";
    }catch(err){
      result.textContent="Could not complete the comparison: "+(err?.message||"Please try again.");
      button.textContent="Try again";
    }finally{button.disabled=false;}
  };
  if($("#cloud-conflict-review"))$("#cloud-conflict-review").onclick=async()=>{
    const button=$("#cloud-conflict-review"),panel=$("#cloud-conflict-panel");
    button.disabled=true;button.textContent="Checking versions…";panel.textContent="Comparing local and cloud copies. Neither copy will be changed.";
    try{
      const user=await getCurrentUser();
      if(!user?.id)throw new Error("Please sign in again.");
      const local=getAccountStoreSnapshot(data);
      const {data:rows,error}=await supabase.from("trading_accounts")
        .select("id,name,account_data,updated_at").eq("user_id",user.id);
      if(error)throw error;
      const cloudById=new Map((rows||[]).map(row=>[String(row.id),row]));
      const conflicts=local.accounts.map(account=>{
        const cloud=cloudById.get(String(account.id));
        if(!cloud||stableJson({name:account.name,data:account.data})===stableJson({name:cloud.name,data:cloud.account_data}))return null;
        return {id:String(account.id),name:account.name,local:account,cloud};
      }).filter(Boolean);
      if(!conflicts.length){
        panel.innerHTML='<p class="tiny">No accounts with different local and cloud contents were found. No records were changed.</p>';
      }else{
        panel.innerHTML='<h3>Choose which version to keep</h3><p class="tiny">Each choice replaces only the selected account on the other side. The other copy is not changed until you choose.</p>'+conflicts.map(item=>{
          const localBalance=item.local.data?.settings?.startingBalance;
          const cloudBalance=item.cloud.account_data?.settings?.startingBalance;
          const fmt=value=>value==null||value===""?"Not set":String(value);
          return '<div class="card" style="margin-top:10px"><strong>'+esc(item.name)+'</strong><div class="metric-row"><span>This device</span><strong>'+esc(fmt(localBalance))+'</strong></div><div class="metric-row"><span>Cloud copy</span><strong>'+esc(fmt(cloudBalance))+'</strong></div><p class="tiny">Cloud last updated: '+esc(item.cloud.updated_at||"Unknown")+'</p><div class="toolbar"><button class="btn primary" data-cloud-resolve="local" data-account-id="'+esc(item.id)+'">Keep this device version</button><button class="btn" data-cloud-resolve="cloud" data-account-id="'+esc(item.id)+'">Use cloud version on this device</button></div></div>';
        }).join("");
      }
      button.textContent="Review again";
    }catch(err){panel.textContent="Could not compare versions: "+(err?.message||"Please try again.");button.textContent="Try again";}
    finally{button.disabled=false;}
  };
  if($("#cloud-conflict-panel"))$("#cloud-conflict-panel").onclick=async event=>{
    const choice=event.target.closest("[data-cloud-resolve]");
    if(!choice)return;
    choice.disabled=true;
    const panel=$("#cloud-conflict-panel"),id=choice.dataset.accountId,side=choice.dataset.cloudResolve;
    try{
      const user=await getCurrentUser();
      if(!user?.id)throw new Error("Please sign in again.");
      const local=getAccountStoreSnapshot(data);
      const localAccount=local.accounts.find(account=>String(account.id)===id);
      if(!localAccount)throw new Error("The local account could not be found.");
      const {data:cloud,error:readError}=await supabase.from("trading_accounts")
        .select("id,name,account_data,updated_at").eq("id",id).eq("user_id",user.id).maybeSingle();
      if(readError)throw readError;
      if(!cloud)throw new Error("The cloud account no longer exists. No version was changed.");
      if(side==="local"){
        const {data:updated,error}=await supabase.from("trading_accounts")
          .update({name:localAccount.name,account_data:localAccount.data,updated_at:new Date().toISOString()})
          .eq("id",id).eq("user_id",user.id).eq("updated_at",cloud.updated_at).select("id,updated_at");
        if(error)throw error;
        if(!updated?.length)throw new Error("The cloud copy changed while you were reviewing it. Compare again; no version was overwritten.");
        const baseline=getCloudSyncBaseline();
        baseline[id]={name:localAccount.name,data:localAccount.data};
        setCloudSyncBaseline(baseline);
        await syncScreenshotsToCloud(user.id,{accounts:[localAccount]});
      }else{
        const localStill=local.accounts.find(account=>String(account.id)===id);
        if(!localStill)throw new Error("The local account changed during review. Compare again.");
        replaceAccountFromCloud(cloud);
        await restoreScreenshotsFromCloud(user.id,[cloud]);
        data=loadData();
        dashboardRange=data.settings.dashboardRange||"all";
        const baseline=getCloudSyncBaseline();
        baseline[id]={name:cloud.name,data:cloud.account_data};
        setCloudSyncBaseline(baseline);
        render();bind();
      }
      panel.textContent=side==="local"?"Selected device version copied to the cloud. Other accounts were not changed.":"Selected cloud version restored to this device. Other accounts were not changed.";
      toast("Conflict resolved for "+localAccount.name+".");
    }catch(err){panel.textContent="Could not resolve this conflict: "+(err?.message||"Please compare again.")+" Neither version was intentionally discarded.";choice.disabled=false;}
  };
  if($("#cloud-restore"))$("#cloud-restore").onclick=async()=>{
    const button=$("#cloud-restore"),result=$("#cloud-check-result");
    button.disabled=true;button.textContent="Checking cloud…";
    try{
      const user=await getCurrentUser();
      if(!user?.id)throw new Error("Your signed-in user could not be verified. Please sign in again.");
      getAccountStoreSnapshot(data);
      const {data:cloudRows,error}=await supabase.from("trading_accounts")
        .select("id,name,account_data,created_at").eq("user_id",user.id);
      if(error)throw error;
      const additions=restoreMissingAccountsFromCloud(cloudRows||[]);
      if(!additions.length){
        result.textContent="No cloud-only accounts were found. Your local accounts were not changed.";
      }else{
        await restoreScreenshotsFromCloud(user.id,additions.map(account=>({account_data:account.data})));
        data=loadData();
        dashboardRange=data.settings.dashboardRange||"all";
        render();bind();
        result.textContent="Recovery complete: "+additions.length+" cloud-only account(s) added to this device: "+additions.map(account=>account.name).join(", ")+". Existing local accounts were kept unchanged; cloud records were not modified.";
        toast("Cloud-only accounts restored. Your existing local accounts were kept.");
      }
      button.textContent="Restore cloud-only accounts";
    }catch(err){
      result.textContent="Cloud recovery could not be completed: "+(err?.message||"Please try again.")+" Existing local accounts were not intentionally overwritten.";
      button.textContent="Try restore again";
    }finally{button.disabled=false;}
  };
  if($("#cloud-migrate"))$("#cloud-migrate").onclick=async()=>{
    const button=$("#cloud-migrate"),result=$("#cloud-check-result");
    button.disabled=true;button.textContent="Preparing review…";
    try{
      const user=await getCurrentUser();
      if(!user?.id)throw new Error("Your signed-in user could not be verified. Please sign in again.");
      const local=getAccountStoreSnapshot(data);
      if(!local.accounts.length)throw new Error("There are no local accounts to upload.");
      const {data:cloudRows,error:readError}=await supabase.from("trading_accounts").select("id,name").eq("user_id",user.id);
      if(readError)throw readError;
      const existingIds=new Set((cloudRows||[]).map(row=>row.id));
      const collisions=local.accounts.filter(account=>existingIds.has(account.id));
      if(collisions.length)throw new Error("At least one local account ID already exists in the cloud. Nothing was uploaded. Contact support before continuing.");
      const names=local.accounts.map(account=>"• "+account.name).join("\n");
      const approved=confirm("Review these "+local.accounts.length+" local account(s) for upload:\n\n"+names+"\n\nThis copies account data into your signed-in private cloud space. It does not delete local data or overwrite cloud records. Linked chart screenshots are handled by automatic cloud sync when available. Continue?");
      if(!approved){result.textContent="Upload cancelled. No records were uploaded or changed.";button.textContent="Review and upload local accounts";return;}
      button.textContent="Uploading…";result.textContent="Uploading your reviewed accounts. Please keep this page open…";
      const now=new Date().toISOString();
      const rows=local.accounts.map(account=>({
        id:account.id,
        user_id:user.id,
        name:account.name,
        account_data:account.data,
        created_at:account.createdAt,
        updated_at:now
      }));
      const {error:insertError}=await supabase.from("trading_accounts").insert(rows);
      if(insertError)throw insertError;
      result.textContent="Migration complete: "+rows.length+" account(s) copied to your private cloud. Your local accounts were kept unchanged. Saved chart screenshots remain on this device.";
      button.textContent="Upload complete";
      button.disabled=true;
    }catch(err){
      result.textContent="Migration not completed: "+(err?.message||"Please try again.")+" Your local records have not been deleted.";
      button.textContent="Try again";
    }finally{if(button.textContent!=="Upload complete")button.disabled=false;}
  };
  if($("#export-json"))$("#export-json").onclick=async()=>{try{const attachments=await exportImages();download("tradeledger-backup.json",JSON.stringify({...data,attachments,exportedAt:new Date().toISOString()},null,2));toast("JSON backup exported, including saved screenshots.");}catch(err){toast("Backup failed: "+err.message,true);}};
  if($("#import-json"))$("#import-json").onchange=async e=>{try{const obj=JSON.parse(await e.target.files[0].text());if(!obj||!Array.isArray(obj.trades)||!Array.isArray(obj.plans)||!Array.isArray(obj.profiles)||!obj.settings)throw Error("Backup structure is not valid.");if(obj.trades.some(t=>!t.id||!t.symbol))throw Error("One or more trade records are invalid.");if(confirm("Replace all current local data with this backup? This cannot be undone.")){const candidate={...obj,schemaVersion:3,settings:{startingBalance:null,balanceStartDate:"",...obj.settings}};delete candidate.attachments;await importImages(obj.attachments||[]);saveData(candidate);data=candidate;render();toast("Backup restored, including supported screenshots.");}}catch(err){toast("Import failed: "+err.message,true);}e.target.value="";};
  if($("#export-csv"))$("#export-csv").onclick=()=>download("tradeledger-trades.csv",csvEncode(data.trades),"text/csv;charset=utf-8");
  if($("#sample-csv"))$("#sample-csv").onclick=()=>download("trades-template.csv",csvEncode([{symbol:"XAUUSD",category:"Gold / Metals",direction:"Buy",status:"Closed",entryDate:"2026-01-01T10:00",exitDate:"2026-01-01T12:00",entry:2650,stop:2645,target:2660,exit:2658,lots:.01,balance:1000,riskPct:1,pnl:8,costs:0,strategy:"Example",setup:"Retest",session:"London",reasonEntry:"Example entry",reasonExit:"Example exit",notes:"Sample row only"}]),"text/csv;charset=utf-8");
  if($("#import-csv"))$("#import-csv").onchange=async e=>{try{const rows=parseCSV(await e.target.files[0].text());if(rows.length<2)throw Error("CSV needs a header and at least one row.");const headers=rows[0].map(x=>x.trim()),required=["symbol","direction","status"];if(!required.every(k=>headers.includes(k)))throw Error("Required columns: symbol, direction, status.");const incoming=rows.slice(1).map(row=>Object.fromEntries(headers.map((h,i)=>[h,row[i]??""]))).filter(t=>t.symbol);const existing=new Set(data.trades.map(t=>`${t.symbol}|${t.entryDate}|${t.entry}|${t.direction}`));const fresh=incoming.filter(t=>!existing.has(`${t.symbol}|${t.entryDate}|${t.entry}|${t.direction}`));if(confirm(`Import ${fresh.length} new rows? ${incoming.length-fresh.length} possible duplicates will be skipped.`)){const candidate=[...data.trades,...fresh.map(t=>({...t,id:freshId()}))],old=data.trades;data.trades=candidate;try{saveData(data);}catch(err){data.trades=old;throw err;}render();toast(`${fresh.length} trades imported; duplicates skipped.`);}}catch(err){toast("CSV import failed: "+err.message,true);}e.target.value="";};
  if($("#reset-data"))$("#reset-data").onclick=async()=>{if(prompt('Type DELETE to erase all local records:')==="DELETE"){try{await clearImages();resetData();data=loadData();render();toast("Local data and screenshots erased.");}catch(err){toast("Reset failed: "+err.message,true);}}};
}

function editProfile(symbol){const old=symbol?profile(symbol):{};const sym=prompt("Instrument symbol:",old?.symbol||"");if(!sym)return;const name=prompt("Display name:",old?.name||sym)||sym;const category=prompt("Category:",old?.category||"Other")||"Other";const quoteCurrency=prompt("Quote currency (e.g. USD):",old?.quoteCurrency||"USD")||"USD";const contractSize=Number(prompt("Contract size (units per 1 lot):",old?.contractSize||""));const minLot=Number(prompt("Minimum lot:",old?.minLot||"0.01"));const lotStep=Number(prompt("Lot step:",old?.lotStep||"0.01"));const costPerLot=Number(prompt("Estimated variable round-trip costs per 1.00 lot (account currency):",old?.costPerLot||"0"));const fixedCosts=Number(prompt("Estimated fixed costs per trade (account currency):",old?.fixedCosts||"0"));const maxLot=Number(prompt("Maximum lot size (optional; enter 100 if unsure):",old?.maxLot||100));const tickSize=Number(prompt("Tick size (optional; 0 if unknown):",old?.tickSize||0));const tickValue=Number(prompt("Tick value per 1.00 lot (optional; 0 if unknown):",old?.tickValue||0));const notes=prompt("Broker specification notes:",old?.notes||"")||"";if(!/^[A-Z]{3}$/.test(quoteCurrency.toUpperCase())||!(contractSize>0&&minLot>0&&lotStep>0)||costPerLot<0||fixedCosts<0){toast("Profile not saved: contract size, minimum lot and lot step must be positive; costs cannot be negative.",true);return;}const item={symbol:sym.toUpperCase(),name,category,quoteCurrency:quoteCurrency.toUpperCase(),contractSize,minLot,lotStep,maxLot:maxLot>0?maxLot:100,costPerLot,fixedCosts,tickSize:tickSize>0?tickSize:null,tickValue:tickValue>0?tickValue:null,notes};const profileError=validateProfile(item);if(profileError){toast(profileError,true);return;}data.profiles=data.profiles.filter(p=>p.symbol!==item.symbol);data.profiles.push(item);persist();toast("Instrument profile saved.");}
$("#close-image").onclick=()=>{$("#image-dialog").close();const im=$("#trade-image-preview");if(im.src.startsWith("blob:"))URL.revokeObjectURL(im.src);im.src="";};$("#close-plan").onclick=()=>$("#plan-dialog").close();$("#cancel-plan").onclick=()=>$("#plan-dialog").close();$("#plan-form").onsubmit=e=>{e.preventDefault();const f=e.currentTarget,t=Object.fromEntries(new FormData(f).entries());if(!t.symbol.trim()){toast("Instrument is required.",true);return;}t.id=t.id||freshId();["entry","stop","target","lots","balance","riskPct"].forEach(k=>{if(t[k]!=="")t[k]=Number(t[k]);});t.status="Planned";const exists=data.plans.some(x=>x.id===t.id);data.plans=exists?data.plans.map(x=>x.id===t.id?t:x):[...data.plans,t];try{saveData(data);}catch(err){toast(err.message,true);return;}$("#plan-dialog").close();render();toast("Trade plan saved.");};
$("#close-trade").onclick=()=>$("#trade-dialog").close();$("#cancel-trade").onclick=()=>$("#trade-dialog").close();
$("#trade-form").onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,fd=new FormData(f),t=Object.fromEntries(fd.entries()),file=fd.get('screenshot');const recordError=validateTradeRecord(t);if(recordError){toast(recordError,true);return;}if(t.status==="Closed"&&(t.pnl===""||!Number.isFinite(Number(t.pnl)))){if(!confirm("No actual realized P&L is entered. Save closed trade without a realized result?"))return;}const existing= t.id && data.trades.find(x=>x.id===t.id);t.id=t.id||freshId();if(existing?.screenshotId)t.screenshotId=existing.screenshotId;if(t.removeScreenshot){if(existing?.screenshotId)try{markScreenshotForCloudDeletion(cloudSyncUserId,existing.screenshotId);}catch(err){toast(err.message,true);return;}await deleteImage(existing?.screenshotId||t.id);t.screenshotId="";}if(file instanceof File&&file.size){try{t.screenshotId=t.id;await putImage(t.id,file);}catch(err){toast(err.message,true);return;}}else if(!existing?.screenshotId)t.screenshotId='';delete t.screenshot;delete t.removeScreenshot;["entry","stop","target","exit","lots","balance","riskPct","pnl","costs"].forEach(k=>{if(t[k]!=="")t[k]=Number(t[k]);});if(t.id&&data.trades.some(x=>x.id===t.id))data.trades=data.trades.map(x=>x.id===t.id?t:x);else data.trades.push(t);try{saveData(data);}catch(err){toast(err.message,true);return;}$("#trade-dialog").close();render();toast("Trade saved.");};

let authBusy=false;
const authRoot=$("#auth-screen");
function enterGuestWorkspace(){
  guestMode=true;activeWorkspaceUserId=null;cloudSyncUserId=null;cloudSyncPending=false;
  clearTimeout(cloudSyncTimer);cloudSyncTimer=null;cloudSyncRetryDelay=5000;
  subscriptionState={loading:false,plan:"free",status:"free",periodEnd:null,cancelAtPeriodEnd:false,error:""};
  setStorageGuest();data=loadData();dashboardRange=data.settings.dashboardRange||"all";
  document.body.classList.remove("auth-locked");
  $("#sign-out")?.setAttribute("hidden","");
  $("#sign-in")?.removeAttribute("hidden");
  updateCloudStatus("offline","GUEST · LOCAL ONLY","Free guest mode. Your data stays in this browser on this device.");
  render();bind();
  if(window.Telegram?.WebApp){try{Telegram.WebApp.ready();Telegram.WebApp.expand();document.documentElement.style.setProperty("--tg-viewport-height",Telegram.WebApp.viewportHeight+"px");}catch(e){console.info("Telegram bridge unavailable; normal browser mode.");}}
}

function showAuth(message="",isError=false){
  document.body.classList.add("auth-locked");
  $("#sign-out")?.setAttribute("hidden","");
  $("#sign-in")?.setAttribute("hidden","");
  authRoot.innerHTML=`<main class="auth-card"><div class="auth-brand"><span class="brand-mark">T</span><div><strong>TradeLedger</strong><small>TRADING WORKSPACE</small></div></div><div class="eyebrow">YOUR PRIVATE TRADING WORKSPACE</div><h1>Welcome back</h1><p class="auth-intro">Sign in to continue to your TradeLedger workspace.</p><form id="auth-form"><label>Email address<input name="email" type="email" autocomplete="email" placeholder="you@example.com" required></label><label>Password<input name="password" type="password" autocomplete="current-password" minlength="8" placeholder="Your password" required></label><button class="btn primary auth-submit" type="submit">Sign in</button></form><p class="auth-message ${isError?"error":""}" role="status"></p><p class="tiny">New registrations are temporarily paused. Existing accounts can still sign in. Your trading records are not affected.</p></main>`;
  const messageNode=authRoot.querySelector(".auth-message");if(messageNode)messageNode.textContent=message;
  $("#auth-form").addEventListener("submit",async e=>{
    e.preventDefault();if(authBusy)return;authBusy=true;
    const form=e.currentTarget,button=form.querySelector("button[type=submit]"),email=form.elements.email.value.trim(),password=form.elements.password.value;
    button.disabled=true;button.textContent="Signing in…";
    try{const result=await signInWithEmail(email,password);await enterWorkspace(result.user);}
    catch(err){showAuth(err?.message||"Sign-in failed. Please try again.",true);}
    finally{authBusy=false;}
  });
}
async function enterWorkspace(user){
  if(!user?.id)throw new Error("Your signed-in user could not be verified. Please sign in again.");
  guestMode=false;
  const legacyIds=getLegacyAccountIds();
  let claimLegacy=false;
  if(legacyIds.length){
    const {data:ownedRows,error}=await supabase.from("trading_accounts").select("id");
    if(error)throw error;
    const ownedIds=new Set((ownedRows||[]).map(row=>String(row.id)));
    claimLegacy=legacyIds.every(id=>ownedIds.has(id));
  }
  setStorageUser(user.id,{claimLegacy});
  let restoredFromCloud=false;
  if(!hasStorageData()){
    const {data:cloudRows,error:cloudReadError}=await supabase.from("trading_accounts")
      .select("id,name,account_data,created_at")
      .eq("user_id",user.id)
      .order("created_at",{ascending:true});
    if(cloudReadError)throw cloudReadError;
    if(cloudRows?.length){
      restoredFromCloud=restoreAccountStoreFromCloud(cloudRows);
      if(restoredFromCloud)await restoreScreenshotsFromCloud(user.id,cloudRows);
    }
  }
  data=loadData();
  await loadSubscriptionStatus(user.id);
  const initialSnapshot=getAccountStoreSnapshot(data);
  const {data:initialCloudRows,error:initialCloudError}=await supabase.from("trading_accounts")
    .select("id,name,account_data").eq("user_id",user.id);
  if(initialCloudError)throw initialCloudError;
  const initialCloudById=new Map((initialCloudRows||[]).map(row=>[String(row.id),row]));
  const initialBaseline=getCloudSyncBaseline();
  for(const account of initialSnapshot.accounts){
    const cloud=initialCloudById.get(String(account.id));
    if(cloud){
      const localState={name:account.name,data:account.data};
      const cloudState={name:cloud.name,data:cloud.account_data};
      if(stableJson(localState)===stableJson(cloudState))initialBaseline[String(account.id)]=localState;
    }
  }
  setCloudSyncBaseline(initialBaseline);
  cloudSyncUserId=user.id;
  activeWorkspaceUserId=user.id;
  cloudSyncPending=localStorage.getItem(pendingSyncKey(user.id))==="1";
  updateCloudStatus(cloudSyncPending?(navigator.onLine?"pending":"offline"):(navigator.onLine?"synced":"offline"),cloudSyncPending?(navigator.onLine?"SYNC PENDING":"OFFLINE · SAVED LOCALLY"):(navigator.onLine?"CLOUD CONNECTED":"OFFLINE"),cloudSyncPending?"A previous save is waiting to be checked and synced.":(navigator.onLine?"Signed in. Cloud access is available.":"Signed in. Changes will be saved locally until internet returns."));
  dashboardRange=data.settings.dashboardRange||"all";
  document.body.classList.remove("auth-locked");
  const logout=$("#sign-out");if(logout){logout.removeAttribute("hidden");logout.onclick=handleSignOut;}
  $("#sign-in")?.setAttribute("hidden","");
  render();bind();
  if(cloudSyncPending&&navigator.onLine)scheduleCloudSync();
  if(restoredFromCloud)toast("Cloud recovery complete. Your trading accounts have been restored to this device.");
  if(window.Telegram?.WebApp){try{Telegram.WebApp.ready();Telegram.WebApp.expand();document.documentElement.style.setProperty("--tg-viewport-height",Telegram.WebApp.viewportHeight+"px");}catch(e){console.info("Telegram bridge unavailable; normal browser mode.");}}
}
async function handleSignOut(){
  try{await signOutUser();enterGuestWorkspace();toast("Signed out. You are now using free guest mode on this device.");}
  catch(err){toast(err?.message||"Could not sign out.",true);}
}
async function start(){
  try{
    const user=await getCurrentUser();
    if(user){await enterWorkspace(user);}
    else enterGuestWorkspace();
  }catch(err){
    console.warn("Could not restore a cloud session; opening guest mode instead.",err);
    try{enterGuestWorkspace();toast("Guest mode is ready. Cloud sign-in could not be checked, so your data will stay on this device.",true);}
    catch(guestError){showAuth("TradeLedger could not open: "+(guestError?.message||"Please refresh and try again."),true);}
  }
}

watchAuthState(user=>{
  if(activeWorkspaceUserId&&!user){
    enterGuestWorkspace();
    toast("You were signed out in another tab. TradeLedger is now in guest mode.");
    return;
  }
  if(activeWorkspaceUserId&&user.id!==activeWorkspaceUserId){
    activeWorkspaceUserId=null;
    cloudSyncUserId=null;
    cloudSyncPending=false;
    clearTimeout(cloudSyncTimer);
    cloudSyncRetryDelay=5000;
    data=null;
    subscriptionState={loading:false,plan:"unknown",status:"unavailable",periodEnd:null,cancelAtPeriodEnd:false,error:"Sign in again to view your subscription."};
    updateCloudStatus("checking","SESSION CHANGED","Reload or sign in again to open the current account safely.");
    showAuth(user?"Your signed-in account changed in another tab. Refresh this page to continue safely.":"You were signed out in another tab. Sign in again to continue.");
  }
});

start();
