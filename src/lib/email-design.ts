import {validatedEmailPath} from './email-links';
import {formatDisplayDate,formatDisplayDateTime} from './date-format';
import {formatAddress} from './address-format';
import {formatPropertyAddress} from './property-address';

export type EmailRow={label:string;value:unknown;format?:'text'|'status'|'money'|'date'|'datetime';roles?:string[]};
export type EmailContext={greeting?:string;preheader?:string;status?:string;rows?:EmailRow[];nextStep?:string;audience?:string};
export type EmailAction={label:string;path:string};
/** Use only an already-authorized property snapshot; no lookups or private attachments. */
export function propertyEmailContext(property:Record<string,any>,rows:EmailRow[]=[],context:Omit<EmailContext,'rows'>={},compatibility:{legacyAddressFormat?:boolean}={}):EmailContext {
  const name=typeof property.title==='string'&&property.title.trim()?property.title:property.buildingName;
  const address=compatibility.legacyAddressFormat?formatAddress(property.address||property.location,property.city,property.state,property.zipCode):formatPropertyAddress(property);
  const unit=typeof property.unitNumber==='string'?property.unitNumber.trim():'';
  return {...context,rows:[{label:'Property',value:name},{label:'Property reference',value:property.id},{label:'Address',value:address},...(unit&&!address.split(/[,;\s]+/).includes(unit)&&!String(name||'').includes(unit)?[{label:'Unit',value:unit}]:[]),{label:'Property category',value:property.propertyCategory||property.propertyType,format:'status'},{label:'Purpose',value:property.listingType,format:'status'},...rows]};
}
/** Confirmed relationship callers supply the canonical authorized tenancy, never listing asking rent. */
export function confirmedTenancyEmailContext(property:Record<string,any>,tenant:Record<string,any>|undefined,context:Omit<EmailContext,'rows'>={}):EmailContext {
  const active=Array.isArray(property.tenants)?property.tenants.filter((row:Record<string,any>)=>row?.isActive===true):[];
  // Older intake records store the deposit only on the property. Scope that fallback
  // to the one matching tenancy; never borrow another tenant's deposit.
  const singleMatching=tenant?.id&&active.length===1&&active[0].id===tenant.id;
  const deposit=tenant&&tenant.securityDeposit!==undefined&&tenant.securityDeposit!==null&&tenant.securityDeposit!==''?tenant.securityDeposit:singleMatching?property.securityDeposit:undefined;
  return propertyEmailContext(property,tenant?[
    {label:'Contractual monthly rent',value:tenant.monthlyRent,format:'money'},
    {label:'Security deposit',value:deposit,format:'money'},
    {label:'Agreement starts',value:tenant.leaseStartDate,format:'date'},
    {label:'Agreement ends',value:tenant.leaseEndDate,format:'date'},
    {label:'Rent due day',value:tenant.paymentDueDate},
    {label:'Notice period',value:tenant.noticePeriod},
    {label:'Maintenance paid by',value:property.maintenanceToBePaidBy},
  ]:[],context);
}
export const emailEscape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function emailTextFromHtml(html:string){return html.replace(/<(head|style|script)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<(?:br\s*\/?|\/p|\/tr|\/h[1-6])>/gi,'\n').replace(/<[^>]+>/g,' ').replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g,s=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'",'&nbsp;':' '}[s]!)).replace(/[ \t]+/g,' ').replace(/\n\s*\n\s*/g,'\n\n').trim();}
export function emailLabel(value:unknown){const labels:Record<string,string>={rent:'For rent',sell:'For sale',pre_leased:'Pre-Leased Sale',manage:'To Manage',assign:'Tenant added',replace:'Tenant replaced',remove:'Tenant removed',notice_served:'Notice issued'};return labels[String(value)]||String(value??'').trim().replace(/[_.-]+/g,' ').replace(/\buid\b/gi,'account').replace(/^./,c=>c.toUpperCase());}
export function emailMoney(value:unknown){
  if(!['number','string'].includes(typeof value)||String(value).trim()===''||!/^\d+(?:\.\d+)?$/.test(String(value).trim()))return '';
  const number=Number(value);return Number.isFinite(number)&&number>=0?`\u20b9${number.toLocaleString('en-IN',{maximumFractionDigits:2})}`:'';
}
export function emailOrigin(){
  try{const url=new URL(process.env.APP_URL||process.env.NEXT_PUBLIC_APP_URL||'');
    const isolatedHttp=process.env.NODE_ENV!=='production'&&url.protocol==='http:'&&(url.hostname==='local'||url.hostname.endsWith('.test'));
    if(url.username||url.password||url.protocol!=='https:'&&!isolatedHttp||/^(localhost|127\.|\[::1\])/.test(url.hostname))return '';
    return url.origin;
  }catch{return '';}
}
export function emailActionUrl(path:unknown){const origin=emailOrigin(),safe=validatedEmailPath(path);return origin&&safe?new URL(safe,origin).href:'';}
export function emailFirstName(value:unknown){
 if(typeof value!=='string')return '';const name=value.trim();
 if(!name||/^(undefined|null|\[object Object\]|PropBank team|Administrator)$/i.test(name)||/[<>@\r\n]/.test(name))return '';
 return name.split(/\s+/)[0];
}
export function emailRows(rows:EmailRow[]=[]){const seen=new Set<string>();return rows.flatMap(row=>{
  if(!['number','string','boolean'].includes(typeof row.value)||row.value===undefined||row.value===null||String(row.value).trim()===''||/^(undefined|null|N\/A|\[object Object\])$/i.test(String(row.value).trim()))return [];
  const value=row.format==='money'?emailMoney(row.value):row.format==='date'?formatDisplayDate(row.value,{},''):row.format==='datetime'?formatDisplayDateTime(row.value,{},''):row.format==='status'?emailLabel(row.value):String(row.value).trim();
  const key=row.label.trim().toLowerCase()+':'+value;return value&&!seen.has(key)?(seen.add(key),[{label:row.label,value}]):[];
});}
/** Server-owned, escaped body fragments only. Never pass customer-supplied HTML. */
export function renderTransactionalEmail(title:string,bodyHtml:string,bodyText:string,action?:EmailAction,context:EmailContext={}){
  const origin=emailOrigin(),href=action?emailActionUrl(action.path):'',rows=emailRows(context.rows?.filter(row=>!row.roles||row.roles.includes(context.audience||''))),greeting=emailFirstName(context.greeting)?`Hello ${emailFirstName(context.greeting)},`:'Hello,',preheader=context.preheader||bodyText.replace(/\s+/g,' ').slice(0,170),status=emailLabel(context.status);
  const fragment=/<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(bodyHtml)?.[1]||bodyHtml;
  const summary=rows.length?`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:22px 0">${rows.map(row=>`<tr><td width="38%" valign="top" style="padding:11px 12px 11px 0;border-bottom:1px solid #E6E1D6;color:#555E59;font-size:14px">${emailEscape(row.label)}</td><td valign="top" style="padding:11px 0;border-bottom:1px solid #E6E1D6;color:#242B28;font-size:15px;word-break:break-word">${emailEscape(row.value)}</td></tr>`).join('')}</table>`:'';
  const button=href?`<table role="presentation" cellpadding="0" cellspacing="0" style="margin:25px 0"><tr><td bgcolor="#10213D" style="padding:14px 22px;border-radius:6px"><a href="${emailEscape(href)}" style="color:#FFFFFF;font-size:15px;font-weight:bold;text-decoration:none;display:inline-block">${emailEscape(action!.label)}</a></td></tr></table><p style="font-size:12px;color:#555E59">If the button does not open, use this link:<br><a href="${emailEscape(href)}" style="color:#10213D;word-break:break-all">${emailEscape(href)}</a></p>`:'';
  const logo=origin?`<img src="${emailEscape(origin)}/images/pb1_logo.png" width="52" height="52" alt="PropBank logo" style="display:block;border:0;background:#FFFFFF"/>`:'';
  const footer='This is a transactional notification from PropBank. Sign in to review the latest authorized information. Never share your password or verification codes.';
  return {html:`<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${emailEscape(title)}</title><style>@media only screen and (max-width:480px){.pb-pad{padding:22px 18px!important}.pb-outer{padding:12px 6px!important}}</style></head><body data-pb-email="2" style="margin:0;padding:0;background:#FAF7F1;color:#242B28;font-family:Arial,Helvetica,sans-serif"><div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${emailEscape(preheader)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="pb-outer" align="center" style="padding:28px 12px"><!--[if mso]><table role="presentation" width="620"><tr><td><![endif]--><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#FFFFFF;border:1px solid #E6E1D6"><tr><td bgcolor="#10213D" class="pb-pad" style="padding:22px 30px;border-bottom:3px solid #C89432"><table role="presentation"><tr><td>${logo}</td><td style="padding-left:14px;color:#FFFFFF;font-size:25px;font-weight:bold">PropBank<br><span style="font-size:12px;font-weight:normal;color:#FAF7F1">Property management, thoughtfully connected</span></td></tr></table></td></tr><tr><td class="pb-pad" style="padding:30px;font-size:15px;line-height:1.7"><p>${emailEscape(greeting)}</p><h1 style="margin:0 0 18px;font-size:25px;line-height:1.3;color:#10213D">${emailEscape(title)}</h1>${status&&!rows.some(row=>row.label.toLowerCase()==='status'&&row.value===status)?`<p style="margin:0 0 20px;color:#10213D;font-weight:bold">Status: ${emailEscape(status)}</p>`:''}${fragment||`<p>${emailEscape(bodyText)}</p>`}${summary}${context.nextStep?`<p><strong>What happens next</strong><br>${emailEscape(context.nextStep)}</p>`:''}${button}</td></tr><tr><td class="pb-pad" style="padding:22px 30px;border-top:1px solid #E6E1D6;background:#FAF7F1;font-size:12px;line-height:1.7;color:#555E59"><strong style="color:#10213D">PropBank</strong><br>${footer}${origin?`<br><a href="${emailEscape(origin)}/support" style="color:#10213D">Contact support</a>`:''}</td></tr></table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`,text:`PropBank\n\n${greeting}\n\n${title}\n\n${bodyText}${status&&!rows.some(row=>row.label.toLowerCase()==='status'&&row.value===status)?`\n\nStatus: ${status}`:''}${rows.length?`\n\n${rows.map(row=>`${row.label}: ${row.value}`).join('\n')}`:''}${context.nextStep?`\n\nWhat happens next: ${context.nextStep}`:''}${href?`\n\n${action!.label}: ${href}`:''}\n\n${footer}${origin?`\nSupport: ${origin}/support`:''}`};
}
