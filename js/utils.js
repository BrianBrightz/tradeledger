export const num=v=>{const n=Number(v);return Number.isFinite(n)?n:null};
export const money=(v,c="USD")=>Number.isFinite(Number(v))?new Intl.NumberFormat(undefined,{style:"currency",currency:c,maximumFractionDigits:2}).format(Number(v)):"—";
export const pct=v=>Number.isFinite(Number(v))?`${Number(v).toFixed(2)}%`:"—";
export const dateOnly=v=>v?String(v).slice(0,10):"";
export const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const sum=(arr,fn)=>arr.reduce((a,x)=>a+(Number(fn(x))||0),0);
export const closed=trades=>trades.filter(t=>t.status==="Closed"&&t.pnl!==""&&t.pnl!=null&&Number.isFinite(Number(t.pnl)));
export function download(name,content,type="application/json"){const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);}
export function csvCell(v){return `"${String(v??"").replace(/"/g,'""')}"`;}
