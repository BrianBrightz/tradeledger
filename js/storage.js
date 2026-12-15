const LEGACY_KEY = "tradeledger.data.v1";
const OWNER_KEY = "tradeledger.local-owner.v1";
const GUEST_KEY = "tradeledger.guest.v1";
let KEY = LEGACY_KEY;

export function setStorageGuest(){ KEY=GUEST_KEY; }

export function getLegacyAccountIds(){
  const raw=localStorage.getItem(LEGACY_KEY);
  if(!raw)return [];
  try{
    const parsed=JSON.parse(raw);
    if(Array.isArray(parsed.accounts))return parsed.accounts.map(a=>a?.id).filter(Boolean).map(String);
    return [];
  }catch(e){throw new Error("Existing local account data could not be safely checked. Your data has not been changed.");}
}

/**
 * Select a user-specific local store. Legacy local data is copied only when
 * the signed-in user's cloud account IDs verify ownership. The legacy copy
 * is retained as a recovery source and is never deleted here.
 */
export function setStorageUser(userId,{claimLegacy=false}={}){
  const id=String(userId||"").trim();
  if(!id)throw new Error("A valid signed-in user is required before opening local trading data.");
  const scopedKey=LEGACY_KEY+".user."+id;
  if(!localStorage.getItem(scopedKey)&&claimLegacy){
    const owner=localStorage.getItem(OWNER_KEY);
    if(!owner||owner===id){
      const legacy=localStorage.getItem(LEGACY_KEY);
      if(legacy){
        localStorage.setItem(scopedKey,legacy);
        localStorage.setItem(OWNER_KEY,id);
      }
    }
  }
  KEY=scopedKey;
}
export function hasStorageData(){
  return localStorage.getItem(KEY)!==null;
}
const SYNC_BASELINE_SUFFIX=".sync-baseline.v1";
export function getCloudSyncBaseline(){
  try{
    const raw=localStorage.getItem(KEY+SYNC_BASELINE_SUFFIX);
    return raw?JSON.parse(raw):{};
  }catch(e){throw new Error("Cloud sync history could not be read safely. Automatic sync has been paused.");}
}
export function setCloudSyncBaseline(value){
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Invalid cloud sync baseline.");
  localStorage.setItem(KEY+SYNC_BASELINE_SUFFIX,JSON.stringify(value));
}
/**
 * Add cloud accounts that are missing locally. Existing local accounts and the
 * active account are preserved exactly; no cloud rows are modified.
 */
/**
 * Replace one existing local account with an explicitly selected cloud copy.
 * Other accounts and the active-account selection are preserved.
 */
export function replaceAccountFromCloud(row){
  if(!row?.id||!row?.name||!row?.account_data||typeof row.account_data!=="object"||Array.isArray(row.account_data)){
    throw new Error("The selected cloud account is incomplete. Local data was not changed.");
  }
  const raw=localStorage.getItem(KEY);
  if(!raw)throw new Error("Local account storage is unavailable.");
  const parsed=JSON.parse(raw);
  if(!Array.isArray(parsed.accounts))throw new Error("Local account storage is not in the expected format.");
  const id=String(row.id);
  if(!parsed.accounts.some(account=>String(account.id)===id))throw new Error("That account is not present on this device.");
  const accounts=parsed.accounts.map(account=>String(account.id)===id?{
    ...account,name:String(row.name),data:normalize(row.account_data)
  }:account);
  localStorage.setItem(KEY,JSON.stringify({...parsed,schemaVersion:4,accounts}));
  return true;
}

export function restoreMissingAccountsFromCloud(rows){
  const raw=localStorage.getItem(KEY);
  if(!raw)throw new Error("Local account storage is not available. Sign in again before restoring.");
  const parsed=JSON.parse(raw);
  if(!Array.isArray(parsed.accounts))throw new Error("Local account storage is not in the expected format. No data was changed.");
  if(!Array.isArray(rows))throw new Error("Cloud account list is invalid. No data was changed.");
  const existingIds=new Set(parsed.accounts.map(account=>String(account.id)));
  const additions=rows.filter(row=>row?.id&&!existingIds.has(String(row.id))).map(row=>{
    if(!row.name||!row.account_data||typeof row.account_data!=="object"||Array.isArray(row.account_data)){
      throw new Error("A cloud account record is incomplete. No local data was changed.");
    }
    return {id:String(row.id),name:String(row.name),createdAt:row.created_at||new Date().toISOString(),data:normalize(row.account_data)};
  });
  if(additions.length){
    const next={...parsed,schemaVersion:4,accounts:[...parsed.accounts,...additions],activeAccountId:parsed.activeAccountId||parsed.accounts[0]?.id||additions[0].id};
    localStorage.setItem(KEY,JSON.stringify(next));
  }
  return additions;
}
/**
 * Restore cloud account rows only into an empty user-scoped local store.
 * Existing local records are never overwritten by this recovery path.
 */
export function restoreAccountStoreFromCloud(rows){
  if(localStorage.getItem(KEY)!==null)return false;
  if(!Array.isArray(rows)||!rows.length)return false;
  const accounts=rows.map(row=>{
    if(!row?.id||!row?.name||!row?.account_data||typeof row.account_data!=="object"||Array.isArray(row.account_data)){
      throw new Error("A cloud account record is incomplete. Your local data has not been changed.");
    }
    return {
      id:String(row.id),
      name:String(row.name),
      createdAt:row.created_at||new Date().toISOString(),
      data:normalize(row.account_data)
    };
  });
  localStorage.setItem(KEY,JSON.stringify({
    schemaVersion:4,
    activeAccountId:accounts[0].id,
    accounts
  }));
  return true;
}
const defaults = {
  schemaVersion: 4,
  settings: {theme:"dark", currency:"USD", riskLimit:1, dashboardRange:"all", startingBalance:null, balanceStartDate:""},
  profiles: [{symbol:"XAUUSD",name:"Gold / US Dollar",category:"Gold / Metals",quoteCurrency:"USD",contractSize:100,minLot:0.01,lotStep:0.01,maxLot:100,tickSize:0.01,tickValue:1,costPerLot:0,fixedCosts:0,notes:"Illustrative default only. Confirm your broker's contract specification."}],
  plans: [], trades: []
};
const clone = value => structuredClone(value);
const normalize = value => { const clean={...value}; delete clean._accounts; delete clean._activeAccountId; return {...clone(defaults),...clean,schemaVersion:4,settings:{...defaults.settings,...value?.settings},profiles:Array.isArray(value?.profiles)?value.profiles:clone(defaults.profiles),plans:Array.isArray(value?.plans)?value.plans:[],trades:Array.isArray(value?.trades)?value.trades.map(t=>({...t,tags:t.tags||"",reviewNotes:t.reviewNotes||""})):[]}; };
function accountRecord(name, value=defaults, id=freshId()) { return {id,name,createdAt:new Date().toISOString(),data:normalize(value)}; }
function unpack(store) {
  const accounts=Array.isArray(store.accounts)&&store.accounts.length?store.accounts:[accountRecord("Instant Account",store)];
  const active=accounts.find(a=>a.id===store.activeAccountId)||accounts[0];
  return {...normalize(active.data),_accounts:accounts.map(({id,name,createdAt})=>({id,name,createdAt})),_activeAccountId:active.id};
}
export function loadData(){
  const raw=localStorage.getItem(KEY);
  if(!raw)return unpack({accounts:[accountRecord("Instant Account")],activeAccountId:null});
  try {
    const parsed=JSON.parse(raw);
    if(!parsed||typeof parsed!=="object")throw new Error("Saved TradeLedger data is not valid JSON. Your original browser data has been left untouched.");
    if(Array.isArray(parsed.accounts))return unpack(parsed);
    if(!Array.isArray(parsed.trades))throw new Error("Saved TradeLedger data is missing its trade list. Your original browser data has been left untouched.");
    return unpack({accounts:[accountRecord("Instant Account",parsed)],activeAccountId:null});
  }catch(e){console.error(e);throw e;}
}
export function saveData(data){
  try {
    const existingRaw=localStorage.getItem(KEY);
    let storedAccounts=[];
    if(existingRaw){const parsed=JSON.parse(existingRaw);if(Array.isArray(parsed.accounts))storedAccounts=parsed.accounts;}
    const id=data._activeAccountId||storedAccounts[0]?.id||freshId();
    const metadata=(data._accounts||[]).find(a=>a.id===id);
    const existing=storedAccounts.find(a=>a.id===id);
    const current={id,name:metadata?.name||existing?.name||"Instant Account",createdAt:metadata?.createdAt||existing?.createdAt||new Date().toISOString(),data:normalize(data)};
    if(storedAccounts.some(a=>a.id===id))storedAccounts=storedAccounts.map(a=>a.id===id?current:a);
    else storedAccounts.push(current);
    localStorage.setItem(KEY,JSON.stringify({schemaVersion:4,activeAccountId:id,accounts:storedAccounts}));
    return true;
  } catch(e){throw new Error("Could not save data. Browser storage may be full or disabled. Export a backup before continuing.");}
}
export function listAccounts(data){return (data._accounts||[]).map(a=>({...a}));}
export function switchAccount(data,id){
  saveData(data);
  const raw=JSON.parse(localStorage.getItem(KEY));
  const selected=raw.accounts.find(a=>a.id===id);
  if(!selected)throw new Error("That account could not be found.");
  raw.activeAccountId=id;localStorage.setItem(KEY,JSON.stringify(raw));
  return unpack(raw);
}
export function createAccount(data,name){
  const clean=String(name||"").trim();
  if(!clean)throw new Error("Enter an account name.");
  if((data._accounts||[]).some(a=>a.name.toLowerCase()===clean.toLowerCase()))throw new Error("An account with that name already exists.");
  saveData(data);
  const raw=JSON.parse(localStorage.getItem(KEY));
  const fresh=accountRecord(clean);
  raw.accounts.push(fresh);raw.activeAccountId=fresh.id;
  localStorage.setItem(KEY,JSON.stringify(raw));
  return unpack(raw);
}
export function resetData(){localStorage.removeItem(KEY);}
export function freshId(){return crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);}

/**
 * Return a safe snapshot of every locally stored trading account.
 * The active account is saved first so the snapshot includes its latest in-memory data.
 * This function never deletes or uploads local records.
 */
export function getAccountStoreSnapshot(data){
  saveData(data);
  const raw=localStorage.getItem(KEY);
  if(!raw)throw new Error("No local TradeLedger data is available to prepare for sync.");
  const parsed=JSON.parse(raw);
  if(!Array.isArray(parsed.accounts))throw new Error("Local account storage is not in the expected format. Your data has not been changed.");
  return {
    schemaVersion:4,
    activeAccountId:parsed.activeAccountId||null,
    accounts:parsed.accounts.map(account=>{
      if(!account||!account.id||!account.name||!account.data)throw new Error("A local account record is incomplete. Your data has not been changed.");
      return {
        id:String(account.id),
        name:String(account.name),
        createdAt:account.createdAt||new Date().toISOString(),
        data:normalize(account.data)
      };
    })
  };
}


export function removeAccount(data,id){
  saveData(data);
  const raw=localStorage.getItem(KEY);
  if(!raw)throw new Error('Local account storage is unavailable.');
  const parsed=JSON.parse(raw);
  if(!Array.isArray(parsed.accounts))throw new Error('Local account storage is not in the expected format.');
  if(!parsed.accounts.some(account=>String(account.id)===String(id)))throw new Error('The selected account could not be found.');
  if(parsed.accounts.length<=1)throw new Error('TradeLedger must keep at least one account.');
  const accounts=parsed.accounts.filter(account=>String(account.id)!==String(id));
  const activeAccountId=String(parsed.activeAccountId)===String(id)?accounts[0].id:parsed.activeAccountId;
  const next={...parsed,schemaVersion:4,accounts,activeAccountId};
  localStorage.setItem(KEY,JSON.stringify(next));
  return unpack(next);
}
