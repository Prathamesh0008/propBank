/** General property editing must not replace the audited tenancy workflow. */
export const ACTIVE_TENANCY_EDIT_NOTICE='This property has an active tenancy. Rental and agreement details must be updated through Manage Tenancy.';
const protectedFields=new Set(['propertyCategory','propertyType','listingType','rentalStatus','isRented','tenants','tenantName','tenantFirstName','tenantLastName','tenantEmail','mobileNumber','primaryNo','ultNo','personName','monthlyRent','securityDeposit','paymentDueDate','agreementPeriod','agreementStartDate','agreementEndDate','agreementStatus','agreementSignedAt','agreementFinalizedAt','leaseStartDate','leaseEndDate','noticePeriod','lockInPeriod','escalationPercentage','escalationAmount','rentSchedule','rentScheduleVersion','maintenanceToBePaidBy','nextAgreementDraft','preLeased']);
export function isTenancyProtectedField(name:string){return protectedFields.has(name)||/^(monthlyRent[1-4](?:st|nd|rd|th)Year|rentFromDate[1-4]|rentToDate[1-4]|tenant[A-Z].*)$/.test(name);}
export function propertyHasActiveTenancy(property:Record<string,any>,canonical:Record<string,any>[]=[]):boolean {
  const active=(tenant:Record<string,any>)=>tenant.isActive===true||(tenant.isActive!==false&&!['terminated','cancelled','completed','inactive'].includes(String(tenant.status||tenant.agreementStatus||''))&&(tenant.status==='active'||tenant.agreementStatus==='active'||property.rentalStatus==='rented'));
  const embedded=Array.isArray(property.tenants)?property.tenants:[];
  const legacyAgreement=!canonical.length&&!embedded.length&&property.rentalStatus==='rented'&&['active','signed','finalized'].includes(String(property.agreementStatus||''));
  return property.hasActiveTenancy===true||canonical.some(active)||embedded.some(active)||legacyAgreement;
}
export function changedTenancyField(input:Record<string,any>,previous:Record<string,any>):string|undefined {
  return Object.keys(input).find(key=>isTenancyProtectedField(key)&&JSON.stringify(input[key])!==JSON.stringify(previous[key]));
}
