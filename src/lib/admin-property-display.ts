type Tenant = {id?:string;isActive?:boolean;securityDeposit?:string;lockInPeriod?:string;leaseStartDate?:string;leaseEndDate?:string;paymentDueDate?:string;noticePeriod?:string};
type Property = {tenants?:Tenant[];securityDeposit?:string;lockInPeriod?:string;agreementStartDate?:string;agreementEndDate?:string;paymentDueDate?:string;noticePeriod?:string};

/** A property-wide agreement can describe one current tenancy, never an unrelated historic row. */
export function adminTenantTerms(property:Property, tenant:Tenant){
  const current=(property.tenants||[]).filter(row=>row.isActive===true);
  const soleCurrent=tenant.isActive===true&&current.length===1&&current[0]===tenant;
  const term=(value:string|undefined,propertyValue:string|undefined)=>value!==undefined&&value!==''?value:soleCurrent?propertyValue:undefined;
  return {
    securityDeposit:term(tenant.securityDeposit,property.securityDeposit),
    lockInPeriod:term(tenant.lockInPeriod,property.lockInPeriod),
    leaseStartDate:term(tenant.leaseStartDate,property.agreementStartDate),
    leaseEndDate:term(tenant.leaseEndDate,property.agreementEndDate),
    paymentDueDate:term(tenant.paymentDueDate,property.paymentDueDate),
    noticePeriod:term(tenant.noticePeriod,property.noticePeriod),
  };
}
