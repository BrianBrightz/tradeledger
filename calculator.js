export function validateTrade({direction,entry,stop,target,contractSize,lotStep,minLot,balance,riskPct}){
  const errors=[];
  if(!(entry>0))errors.push("Enter a positive entry price.");
  if(!(stop>0))errors.push("Enter a positive stop-loss price.");
  if(entry>0&&stop>0&&entry===stop)errors.push("Stop-loss distance must be greater than zero.");
  if(entry>0&&stop>0&&direction==="Buy"&&stop>=entry)errors.push("For a Buy, stop loss should normally be below entry.");
  if(entry>0&&stop>0&&direction==="Sell"&&stop<=entry)errors.push("For a Sell, stop loss should normally be above entry.");
  if(target!=null&&target!==""&&entry>0&&((direction==="Buy"&&Number(target)<=entry)||(direction==="Sell"&&Number(target)>=entry)))errors.push("Take-profit must be on the profit side of entry.");
  if(!(contractSize>0))errors.push("Configure a positive contract size for this instrument.");
  if(!(lotStep>0)||!(minLot>0))errors.push("Configure a positive minimum lot and lot step.");
  if(balance!=null&&balance!==""&&!(balance>0))errors.push("Account balance must be positive.");
  if(riskPct!=null&&riskPct!==""&&!(riskPct>0&&riskPct<=100))errors.push("Risk percentage must be greater than 0 and no more than 100.");
  return errors;
}
export function estimate({entry,stop,target,contractSize,lots,costPerLot=0,fixedCosts=0}){
  const distance=Math.abs(entry-stop), reward=target==null?null:Math.abs(target-entry);
  const grossLoss=distance*contractSize*lots, costs=fixedCosts+costPerLot*lots;
  return {distance,grossLoss,costs,netLoss:grossLoss+costs,grossReward:reward==null?null:reward*contractSize*lots,netReward:reward==null?null:reward*contractSize*lots-costs,rr:reward==null||grossLoss+costs<=0||reward*contractSize*lots-costs<=0?null:(reward*contractSize*lots-costs)/(grossLoss+costs)};
}
export function floorLot(raw,step){if(!(raw>0&&step>0))return 0;return Math.floor((raw+1e-10)/step)*step;}
export function lotByRisk({balance,riskPct,entry,stop,target,contractSize,costPerLot=0,fixedCosts=0,minLot,lotStep,maxLot=Infinity}){
  const budget=balance*riskPct/100,perLot=Math.abs(entry-stop)*contractSize+costPerLot;
  if(!(perLot>0)||fixedCosts>=budget)return {budget,lot:0,raw:0,estimate:null,reason:"Risk budget does not cover fixed costs or required inputs are invalid."};
  const raw=(budget-fixedCosts)/perLot,lot=floorLot(Math.min(raw,maxLot),lotStep);
  if(lot<minLot)return {budget,lot:0,raw,estimate:null,reason:"The minimum lot size would exceed your risk budget."};
  return {budget,lot,raw,estimate:estimate({entry,stop,target,contractSize,lots:lot,costPerLot,fixedCosts}),reason:null};
}
