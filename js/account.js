import {closed} from "./utils.js";

// The opening balance is a baseline. Only closed trades dated on/after the
// baseline date contribute to the tracked account balance.
export function accountSummary(settings, trades){
  const start = Number(settings?.startingBalance);
  const startDate = String(settings?.balanceStartDate || "");
  if (!Number.isFinite(start) || start < 0 || !startDate) return null;
  const included = closed(trades).filter(t => {
    const date = String(t.exitDate || t.entryDate || "").slice(0, 10);
    return date && date >= startDate;
  });
  included.sort((a,b) => String(a.exitDate || a.entryDate || "").localeCompare(String(b.exitDate || b.entryDate || "")));
  let running = start;
  const history = included.map(trade => { running += Number(trade.pnl); return {label:String(trade.exitDate || trade.entryDate || "").slice(5,10), value:running}; });
  const net = running - start;
  return {startingBalance:start, startDate, net, currentBalance:running, growthPct:start>0?net/start*100:0, tradeCount:included.length, trades:included, history};
}
