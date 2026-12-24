import {formatDisplayDate} from './date-format';
import {formatPropertyAddress,readPropertyAddress,propertyAddressRows} from './property-address';
import {readStoredPropertyMoney} from './property-presentation';
type Data=Record<string,any>;
const text=(value:unknown)=>typeof value==='string'&&!/^(N\/A|unknown|undefined|null|-+)$/i.test(value.trim())?value.trim():'';
export function relationshipPropertyIdentified(property:Data){return !!(text(property.title)||text(property.buildingName))&&!!formatPropertyAddress(property)&&!!(text(property.address)||text(property.location)||text(readPropertyAddress(property).structured.streetLocality));}
/** A limited display projection, only after the server verifies the exact invitation/viewer. */
export function relationshipReviewDetails(property:Data,tenant?:Data){
 if(tenant&&(!tenant.id||tenant.propertyId!==property.id||tenant.ownerUID!==property.ownerUID||!Array.isArray(property.tenants)||!property.tenants.some((row:Data)=>row?.id===tenant.id)))tenant=undefined;
 const active=Array.isArray(property.tenants)?property.tenants.filter((row:Data)=>row?.isActive===true):[];
 const deposit=tenant?.securityDeposit!==undefined&&tenant.securityDeposit!==null&&tenant.securityDeposit!==''?tenant.securityDeposit:tenant?.id&&active.length===1&&active[0].id===tenant.id?property.securityDeposit:undefined;
 const money=(value:unknown)=>{const amount=readStoredPropertyMoney(value,true);return amount===null?undefined:String(amount);};
 const date=(value:unknown)=>formatDisplayDate(value,{},'')?value:undefined;
 const due=Number(tenant?.paymentDueDate);
 const values:Data={propertyName:text(property.title)||text(property.buildingName),buildingName:text(property.buildingName),unitNumber:typeof property.unitNumber==='number'&&Number.isFinite(property.unitNumber)?String(property.unitNumber):text(property.unitNumber),category:text(property.propertyCategory)||text(property.propertyType),structure:text(property.structure),address:formatPropertyAddress(property),monthlyRent:tenant?money(tenant.monthlyRent):undefined,securityDeposit:tenant?money(deposit):undefined,agreementStartDate:date(tenant?.leaseStartDate),agreementEndDate:date(tenant?.leaseEndDate),paymentDueDate:Number.isInteger(due)&&due>=1&&due<=31?String(due):undefined,tenancyRevision:Number(property.tenancyRevision||0),rentTermsVersion:Number(property.rentTermsVersion||0)};
 return Object.fromEntries(Object.entries(values).filter(([,value])=>value!==undefined&&value!==null&&value!==''));
}
/** Limited connection context for an invited Owner and the authorized Admin. */
export function ownerConnectionSummary(property:Data,context:{tenantName?:string;requestStatus?:string;requestedAt?:unknown}={}){
 const address=Object.fromEntries(propertyAddressRows(property).map(row=>[row.label,row.value]));
 return Object.fromEntries(Object.entries({
  propertyName:text(property.title)||text(property.buildingName),
  propertyType:text(property.propertyCategory)||text(property.propertyType),
  configuration:text(property.configuration)||text(property.structure),
  buildingName:text(property.buildingName),
  locality:text(address['Street / Locality']),
  city:text(address.City)||text(property.city),
  district:text(address.District)||text(property.district),
  tenantName:text(context.tenantName),
  requestDate:formatDisplayDate(context.requestedAt,{},''),
  requestStatus:text(context.requestStatus),
 }).filter(([,value])=>!!value));
}
