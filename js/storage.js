const KEY = "tradeledger.data.v1";
const defaults = {
  schemaVersion: 3,
  settings: {theme:"dark", currency:"USD", riskLimit:1, dashboardRange:"all", startingBalance:null, balanceStartDate:""},
  profiles: [{symbol:"XAUUSD",name:"Gold / US Dollar",category:"Gold / Metals",quoteCurrency:"USD",contractSize:100,minLot:0.01,lotStep:0.01,maxLot:100,tickSize:0.01,tickValue:1,costPerLot:0,fixedCosts:0,notes:"Illustrative default only. Confirm your broker's contract specification."}],
  plans: [], trades: []
};
export function loadData(){
  const raw=localStorage.getItem(KEY);
  if(!raw)return structuredClone(defaults);
  try {
    const parsed=JSON.parse(raw);
    if(!parsed||typeof parsed!=="object"||!Array.isArray(parsed.trades))throw new Error("Saved TradeLedger data is not valid JSON or is missing its trade list. Your original browser data has been left untouched.");
    const migrated={...structuredClone(defaults),...parsed, schemaVersion:3, settings:{...defaults.settings,...parsed.settings}, profiles:Array.isArray(parsed.profiles)?parsed.profiles:structuredClone(defaults.profiles), plans:Array.isArray(parsed.plans)?parsed.plans:[], trades:parsed.trades.map(t=>({...t,tags:t.tags||"",reviewNotes:t.reviewNotes||""}))};
    return migrated;
  }catch(e){console.error(e);throw e;}
}
export function saveData(data){
  try { localStorage.setItem(KEY,JSON.stringify({...data,schemaVersion:3})); return true; }
  catch(e){ throw new Error("Could not save data. Browser storage may be full or disabled. Export a backup before continuing."); }
}
export function resetData(){localStorage.removeItem(KEY);}
export function freshId(){return crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);}
