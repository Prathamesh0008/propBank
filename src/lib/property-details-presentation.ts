import {formatDisplayDate} from './date-format';
type DisplayRecord=Record<string,any>;
function normalizedSchedule(value:unknown):unknown[]|null {
  if(!Array.isArray(value)||!value.length)return null;
  const rows=[];
  for(const row of value){
    if(!row||typeof row!=='object'||!['number','string'].includes(typeof row.amount)||String(row.amount).trim()==='')return null;
    const amount=Number(row.amount),months=Number(row.months||11),from=formatDisplayDate(row.fromDate,{},''),to=formatDisplayDate(row.toDate,{},'');
    if(!Number.isFinite(amount)||amount<0||Math.abs(amount)>Number.MAX_SAFE_INTEGER||!Number.isInteger(months)||months<1||!from||!to)return null;
    rows.push([String(row.year??'').trim(),months,amount,from,to]);
  }
  return rows;
}
/** Display comparison only. No schedule, amount or contract data is changed. */
export function sameDisplayedRentSchedule(left:unknown,right:unknown):boolean {
  const a=normalizedSchedule(left),b=normalizedSchedule(right);
  return !!a&&!!b&&JSON.stringify(a)===JSON.stringify(b);
}
/** Existing writes mirror the sole active tenant's terms into the property contract.
 * Without a unique tenant identity and matching agreement dates, keep both tables.
 * Multiple active tenants always retain independent schedules, even when amounts match.
 */
export function hideDuplicateTenantRentSchedule(property:DisplayRecord,tenant:DisplayRecord):boolean {
  const active=Array.isArray(property.tenants)?property.tenants.filter((row:DisplayRecord)=>row?.isActive):[];
  if(active.length!==1||!tenant.id||active[0].id!==tenant.id||!tenant.isActive)return false;
  if(tenant.propertyId&&tenant.propertyId!==property.id||tenant.ownerUID&&property.ownerUID&&tenant.ownerUID!==property.ownerUID)return false;
  const start=formatDisplayDate(property.agreementStartDate,{},''),end=formatDisplayDate(property.agreementEndDate,{},'');
  if(!start||!end||start!==formatDisplayDate(tenant.leaseStartDate,{},'')||end!==formatDisplayDate(tenant.leaseEndDate,{},''))return false;
  return sameDisplayedRentSchedule(property.rentSchedule,tenant.rentSchedule);
}
