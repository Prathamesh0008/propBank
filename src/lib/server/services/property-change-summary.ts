import {emailMoney} from '@/lib/email-design';
import {formatDisplayDate} from '@/lib/date-format';
import type {RecordData} from './contracts';

// Explicitly allow only non-sensitive fields from the property edit form.
const fields: Array<[string,string,('money'|'date'|'text')?]> = [
 ['title','Property name'],['propertyCategory','Category'],['structure','Property type'],['configuration','Configuration'],['listingType','Purpose'],
 ['unitNumber','Unit'],['floor','Floor'],['buildingName','Building'],['carpetArea','Carpet area'],['carpetAreaUnit','Carpet area unit'],['constructedArea','Constructed area'],['constructedAreaUnit','Constructed area unit'],['plotArea','Plot area'],['plotAreaUnit','Plot area unit'],
 ['expectedRent','Expected rent','money'],['monthlyRent','Monthly rent','money'],['sellingPrice','Selling price','money'],['securityDeposit','Security deposit','money'],['paymentDueDate','Rent due day'],['agreementPeriod','Agreement duration'],['agreementStartDate','Agreement start','date'],['agreementEndDate','Agreement end','date'],['noticePeriod','Notice period'],['lockInPeriod','Lock-in period'],['escalationPercentage','Rent escalation'],['escalationAmount','Escalation amount','money'],['unitCondition','Unit condition'],['maintenanceToBePaidBy','Maintenance paid by'],['rentalStatus','Rental status'],['projectCondition','Project condition'],['possessionDate','Possession date','date'],
 ['structuredAddress.structured.streetLocality','Street / locality'],['structuredAddress.structured.city','City'],['structuredAddress.structured.district','District'],['structuredAddress.structured.state','State'],['structuredAddress.structured.postalCode','Postal code'],['structuredAddress.structured.country','Country'],
 ['preLeased.monthlyRentalIncome','Pre-leased monthly rent','money'],['preLeased.securityDeposit','Pre-leased security deposit','money'],['preLeased.leaseStartDate','Pre-leased start','date'],['preLeased.leaseEndDate','Pre-leased end','date'],['preLeased.leaseTenureMonths','Pre-leased duration'],
 ['nextAgreementDraft.startDate','Next agreement start','date'],['nextAgreementDraft.endDate','Next agreement end','date'],['nextAgreementDraft.monthlyRent','Next agreement rent','money'],['nextAgreementDraft.securityDeposit','Next agreement deposit','money'],['nextAgreementDraft.durationMonths','Next agreement duration'],
];
const get=(source:RecordData,path:string):unknown=>path.split('.').reduce<unknown>((value,key)=>value&&typeof value==='object'?(value as RecordData)[key]:undefined,source);
const display=(value:unknown,format:'money'|'date'|'text'='text')=>{
 if(value==null||typeof value==='string'&&!value.trim())return 'Not recorded';
 if(!['string','number','boolean'].includes(typeof value))return 'Not recorded';
 if(format==='money')return emailMoney(value)||String(value).trim();
 if(format==='date')return formatDisplayDate(value,{},String(value));
 if(typeof value==='boolean')return value?'Yes':'No';
 return String(value).trim();
};
export function propertyChangeSummary(before:RecordData,after:RecordData){
 const rows=fields.flatMap(([path,label,format])=>{const previous=display(get(before,path),format),updated=display(get(after,path),format);return previous===updated?[]:[{label,previous,updated}];});
 if(JSON.stringify(before.images||[])!==JSON.stringify(after.images||[])||JSON.stringify(before.internalImages||[])!==JSON.stringify(after.internalImages||[]))rows.push({label:'Property images',previous:'Previous',updated:'Updated'});
 if(String(before.specificComments||'').trim()!==String(after.specificComments||'').trim())rows.push({label:'Additional comments',previous:'Previous',updated:'Updated'});
 return rows;
}
export function propertyChangesText(changes:ReturnType<typeof propertyChangeSummary>){return changes.length?changes.map(change=>`${change.label}: ${change.previous} → ${change.updated}`).join('\n'):'No reportable editable fields changed.';}
