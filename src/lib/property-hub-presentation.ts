const moneyFormat=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
export function hubMoney(value:unknown){return value!==null&&value!==undefined&&String(value).trim()!==''&&Number.isFinite(Number(value))?moneyFormat.format(Number(value)):'Not recorded';}
export function hubLabel(value:unknown){return typeof value==='string'&&value.trim()?value.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase()):'Not recorded';}
export function hubEventLabel(value:unknown){
  const text=String(value||'Activity recorded');
  const known:Record<string,string>={'Agreement: consent_requested':'Renewal requested','Agreement: consent_accepted':'Renewal request accepted','Agreement: consent_rejected':'Renewal request declined','Agreement: request':'Agreement request submitted','Agreement: approve':'Agreement approved','Agreement: reject':'Agreement request declined'};
  return text==='Property updated (latest stored update)'?'Property information updated':known[text]||hubLabel(text);
}
