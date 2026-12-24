import {rentPaymentPeriod} from './rent-payment-period';
import {shiftDay} from './reminder-policy';
type Data=Record<string,any>;
export function rentReportOwnerUID(
  property: Data,
  tenant: Data
): string {
  return property.ownerUID ||
    (
      property.createdAs === 'tenant' &&
      property.connectedOwnerUID &&
      property.connectedOwnerUID === tenant.connectedOwnerUID
        ? property.connectedOwnerUID
        : ''
    );
}
export function rentMonthOffset(month:string,offset:number){const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m-1+offset,15)).toISOString().slice(0,7);}
export function rentReportTerms(property:Data,tenant:Data,month:string,period:Extract<ReturnType<typeof rentPaymentPeriod>,{state:'eligible'}>){
 return JSON.stringify([month,rentReportOwnerUID(property,tenant),tenant.userUID,period.coverage.contractStart,period.coverage.contractEnd,period.coverage.contractVersion,String(tenant.agreementVersion||property.agreementVersion||''),period.coverage.resolved.amount,period.coverage.resolved.dueDate,period.balance.amount,period.balance.outstanding]);
}
export function monthlyRentState(property:Data,tenant:Data,month:string,today:string,activeCount:number,report?:Data){
 const period=rentPaymentPeriod(property,tenant,month,today,activeCount);
 const blocked=(reason:string)=>({month,canReport:false,status:'review_required',reason});
 if(period.state!=='eligible')return blocked('Agreement coverage or rent commencement requires review.');
 if(property.rentLedger?.[month]&&!property.rentLedgersByTenancy?.[tenant.id]?.[month]&&!tenant.rentLedger?.[month])return blocked('An older shared rent record requires review.');
 const amountPaise=Math.round(Number(period.coverage.resolved.amount)*100),outstandingPaise=Math.round(Number(period.balance.outstanding)*100);
 if(!Number.isSafeInteger(amountPaise)||amountPaise<=0||!Number.isSafeInteger(outstandingPaise)||outstandingPaise<0)return blocked('Contractual rent or balance requires review.');
 const terms=rentReportTerms(property,tenant,month,period),dueDate=period.coverage.resolved.dueDate,activationDate=shiftDay(dueDate,-7);
 const base={month,amount:period.coverage.resolved.amount,amountPaise,outstanding:period.balance.outstanding,dueDate,activationDate,terms,canReport:false,status:period.balance.status,reason:''};
 if(outstandingPaise===0)return {...base,status:'settled',reason:'This month is already settled.'};
 if(report){if(report.status==='reported_paid'&&report.propertyId===property.id&&report.tenancyId===tenant.id&&report.tenantUID===tenant.userUID&&report.ownerUID===rentReportOwnerUID(property,tenant)&&report.month===month&&report.terms===terms)return {...base,status:'reported_paid',reason:'Reported Paid for this month.'};return {...base,status:'review_required',reason:'The declaration or contractual terms changed; authorized review is required.'};}
 if(month>rentMonthOffset(today.slice(0,7),1)||today<activationDate)return {...base,status:'not_open',reason:`Available from ${activationDate}.`};
 // A next-calendar-month bill is reportable only inside its scheduled -7 window,
 // not through a separate advance-payment facility.
 return {...base,canReport:true,status:today>dueDate?'overdue':period.balance.status};
}
export function reportSuppressesRentReminder(property:Data,tenant:Data,month:string,today:string,activeCount:number,report?:Data){return !!report&&monthlyRentState(property,tenant,month,today,activeCount,report).status==='reported_paid';}
