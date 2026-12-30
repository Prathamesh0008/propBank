import {publicPropertyText} from '@/lib/public-unit-privacy';
import {publicPropertyLocation,publicPropertyTitle} from '@/lib/public-property-location';
import {legacyFileUrl,mediaId} from '../file-projection';
import {formatPropertyAddress} from '@/lib/property-address';
import {redactPersonalAddresses} from '@/lib/personal-address';
import {propertyPricing,readStoredPropertyMoney} from '@/lib/property-presentation';
import {validPropertyMoney} from '@/lib/property-money';
import {rentForBillingPeriod,localRentDate} from '@/lib/rent-resolution';
import {purposeFields,leaseSummary,leaseExpired} from '@/lib/property-purpose';
import 'server-only';
import { schemas, projections } from './go-contracts';

// Mixed interface{} timestamps and nil arrays are part of the existing Go contract.
export type RecordData = Record<string, unknown>;
export const isRecord = (v: unknown): v is RecordData => !!v && typeof v === 'object' && !Array.isArray(v);
export const stringValue = (v: unknown) => typeof v === 'string' ? v : '';
const zeroDate = '0001-01-01T00:00:00Z';
// Additive native fields live outside the generated legacy Go schemas.
const tenantLinkFields = {linkConfirmationRequired: 'bool', phoneE164: 'string'};
function tenantLinkValues(name: string, input: RecordData): RecordData {
  if(name==='RentScheduleItem')return 'months' in input?{months:typedValue('string',input.months,true,'RentScheduleItem.months')}:{};
  if(['CreateAdminNotificationRequest','AdminNotification'].includes(name)){
    const out:RecordData={};
    for(const key of ['bhk','structure','location']){
      if(key in input&&input[key]!==undefined&&input[key]!==null&&input[key]!==''){
        out[key]=typedValue('string',input[key],true,`${name}.${key}`);
      }
    }
    return out;
  }
  if (!['Tenant', 'TenantInfo'].includes(name)) return {};
  const inventory=Object.fromEntries(['agreementInventory','inventoryHistory','rentAgreementSnapshots','rentEffectiveFrom','rentTermsVersion','previousAddressStructured','previousAddressVersion'].filter(key=>key in input).map(key=>[key,input[key]]));
  return {...inventory,...('rentSchedule'in input?{rentSchedule:typedValue('[]RentScheduleItem',input.rentSchedule,true,'Tenant.rentSchedule')}:{}),...Object.fromEntries(Object.entries(tenantLinkFields).filter(([key]) => key in input)
    .map(([key, type]) => [key, typedValue(type, input[key], true, key)]))};
}

function defaultValue(type: string): unknown {
  if (['string', 'UserRole', 'ServiceCategory', 'ServiceStatus'].includes(type)) return '';
  if (type === 'bool') return false;
  if (type === 'int' || type === 'float64') return 0;
  if (type === 'time.Time') return zeroDate;
  if (type.startsWith('[]') || type.startsWith('*') || type === 'interface{}') return null;
  return model(type, {});
}

function typedValue(type: string, value: unknown, validate: boolean, field: string): unknown {
  if (value == null) return defaultValue(type);
  const fail = () => { throw new Error(`json: cannot unmarshal ${Array.isArray(value) ? 'array' : typeof value==='boolean'?'bool':typeof value} into Go struct field ${field} of type ${type}`); };
  if (['string', 'UserRole', 'ServiceCategory', 'ServiceStatus'].includes(type)) { if (typeof value !== 'string') fail(); return value; }
  if (type === 'bool') { if (typeof value !== 'boolean') fail(); return value; }
  if (type === 'int' || type === 'float64') { if (typeof value !== 'number' || !Number.isFinite(value) || (type === 'int' && !Number.isInteger(value))) fail(); return value; }
  if (type === 'time.Time' || type === '*time.Time') {
    if (value instanceof Date || (isRecord(value) && typeof value.toDate === 'function')) return value;
    if (typeof value === 'string' && (value === zeroDate || !Number.isNaN(Date.parse(value)))) return value;
    fail();
  }
  if (type === 'interface{}') return value;
  if (type.startsWith('[]')) {
    if (!Array.isArray(value)) return fail();
    return value.map(v => typedValue(type.slice(2), v, validate, field));
  }
  if (type.startsWith('*')) return typedValue(type.slice(1), value, validate, field);
  if (!isRecord(value)) return fail();
  return model(type, value, validate);
}

export function model(name: string, input: RecordData, validate = false): RecordData {
  const result: RecordData = {};
  for (const field of schemas[name] || []) {
    const key = Object.keys(input).filter(k => k.toLowerCase() === field.name.toLowerCase()).at(-1);
    result[field.name] = typedValue(field.type, key === undefined ? undefined : input[key], validate, `${name}.${field.name}`);
  }
  return {...result, ...tenantLinkValues(name, input)};
}

function empty(value: unknown) {
  return value == null || value === '' || value === false || value === 0 || (Array.isArray(value) && !value.length);
}

export function storeModel(name: string, input: RecordData): RecordData {
  const result: RecordData = {};
  for (const field of schemas[name]) {
    const value = input[field.name];
    // Firestore Go SDK also considers a zero time.Time empty; encoding/json
    // still emits that time in responses. Keep those two contracts distinct.
    if (field.storeOmit && (empty(value) || (field.type === 'time.Time' && wireValue(value) === zeroDate))) continue;
    result[field.store] = nestedModel(field.type, value, true);
  }
  return {...result, ...tenantLinkValues(name, input)};
}

function nestedModel(type: string, value: unknown, store: boolean): unknown {
  if (value == null) return null;
  if (type.startsWith('[]')) return (value as unknown[]).map(v => nestedModel(type.slice(2), v, store));
  if (schemas[type.replace(/^\*/, '')] && isRecord(value)) return store ? storeModel(type.replace(/^\*/, ''), value) : wireModel(type.replace(/^\*/, ''), value);
  if (store && (type === 'time.Time' || type === '*time.Time') && typeof value === 'string') return new Date(value);
  if (!store && (type === 'time.Time' || type === '*time.Time') && typeof value === 'string') return value.replace(/\.([0-9]*?)0+Z$/, (_,fraction:string)=>fraction ? `.${fraction}Z`:'Z');
  return store ? value : wireValue(value);
}

export function wireValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString().replace(/\.([0-9]*?)0+Z$/, (_,fraction:string)=>fraction ? `.${fraction}Z`:'Z');
  if (isRecord(value) && typeof value.toDate === 'function') {
    const timestamp = value as unknown as { seconds: number; nanoseconds: number; toDate(): Date };
    const base = new Date(timestamp.seconds * 1000).toISOString().slice(0,19);
    const fraction = String(timestamp.nanoseconds).padStart(9,'0').replace(/0+$/, '');
    return `${base}${fraction ? `.${fraction}` : ''}Z`;
  }
  if (Array.isArray(value)) return value.map(wireValue);
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,wireValue(v)]));
  return value;
}

export function wireModel(name: string, input: RecordData): RecordData {
  const result: RecordData = {};
  for (const field of schemas[name]) {
    if (field.omit && empty(input[field.name])) continue;
    result[field.name] = nestedModel(field.type,input[field.name],false);
  }
  return {...result, ...wireValue(tenantLinkValues(name, input)) as RecordData};
}

export function parsePrice(value: unknown) { return Number.parseFloat(stringValue(value).replace(/[₹,]/g,'').trim()); }
export const ownerReviewFields=['moderationStatus','moderationRevision','moderationReason','moderationSubmittedAt','moderationReviewedAt'] as const;
/** Compatible read projection; storage and submission validation remain unchanged. */
export function propertyReadValues(input:RecordData):RecordData {
  const property={...input};
  for(const [key,alias] of [['expectedRent','expected_rent'],['monthlyRent','monthly_rent'],['sellingPrice','selling_price']]) {
    if((property[key]===undefined||property[key]===null||property[key]==='')&&(typeof property[alias]==='string'||typeof property[alias]==='number')&&validPropertyMoney(String(property[alias])))property[key]=String(property[alias]);
  }
  for(const key of ['monthlyRent','sellingPrice','securityDeposit','expectedRent','carpetArea','constructedArea','plotArea','floor'])if(typeof property[key]==='number'&&Number.isFinite(property[key]))property[key]=String(property[key]);
  for(const key of ['monthlyRent','sellingPrice','securityDeposit','expectedRent']){
    const value=property[key];
    // Canonical decimal strings are authoritative; do not round or reformat them.
    if(typeof value==='string'&&!validPropertyMoney(value,key!=='securityDeposit')&&readStoredPropertyMoney(value,key==='securityDeposit')!==null)property[key]=value.replace(/[\u20b9,\s]/g,'');
  }
  return property;
}
export function propertyResponse(property: RecordData, projection = 'normal', userRole?: string) {
  const result = model('PropertyResponse', {});
  property=propertyReadValues(property);
  for (const [to,from] of projections[projection]) result[to] = property[from];
  if (projection === 'normal') {
    result.price = property.price;
    if (property.price === 0) {
      const fallback = property.listingType === 'rent' ? property.expectedRent||property.monthlyRent : ['sell','sell_rent','pre_leased'].includes(String(property.listingType)) ? property.sellingPrice : '';
      const price = parsePrice(fallback);
      if (Number.isFinite(price)) result.price = price;
    }
  }
  if (projection==='normal'&&['rent','sell','pre_leased','manage'].includes(String(property.listingType))) {
    const price=propertyPricing(property).amount;
    // Keep the legacy generic field for authorized readers, without inventing an
    // effective contractual rent. Public unresolved prices remain unavailable.
    result.price=price??(userRole&&property.listingType!=='manage'?result.price:0);
  }
  if (userRole) result.userRole = userRole;
  const response=wireModel('PropertyResponse',result);
  if(userRole)for(const key of ['structuredAddress','addressVersion'])if(key in property)response[key]=wireValue(property[key]);
  if(userRole)for(const field of schemas.Property)if(field.name!=='price')response[field.name]=nestedModel(field.type,property[field.name],false);
  if(userRole)for(const key of ['createdAs','submittedByUID','ownershipVerification','reportedOwner'])if(key in property)response[key]=wireValue(property[key]);
  if(userRole==='owner'||userRole==='admin')for(const key of ownerReviewFields)if(key in property)response[key]=wireValue(property[key]);
  if(userRole==='admin')for(const key of ['moderationReviewerUID','moderationHistory','adminIntake','createdByUID','relationshipHistory'])if(key in property)response[key]=wireValue(property[key]);
  for(const key of ['propertyCategory','buildingName','plotArea','areaUnit','carpetAreaUnit','constructedAreaUnit','plotAreaUnit','expectedRent','structure','agreementStatus','anticipatedTerminationDate','noticeStartDate','terminationDate','agreementHistory','agreementRequest','nextAgreementDraft','isRented'])if(key in property)response[key]=wireValue(property[key]);
  if(userRole==='admin'||userRole==='tenant')for(const key of ['ownershipVerificationReason','ownershipVerificationVersion'])if(key in property)response[key]=wireValue(property[key]);
  if(userRole==='admin')for(const key of ['ownershipVerificationReviewerUID','ownershipVerificationReviewedAt','ownershipVerificationHistory','ownershipVerificationAudit'])if(key in property)response[key]=wireValue(property[key]);
  if(Array.isArray(property.rentSchedule))response.rentSchedule=wireValue(property.rentSchedule);
  if(userRole){for(const key of ['rentAgreementSnapshots','rentEffectiveFrom','rentTermsVersion','tenancyRevision'])if(key in property)response[key]=wireValue(property[key]);response.effectiveMonthlyRent=rentForBillingPeriod(property,localRentDate(property).slice(0,7)).amount;}
  if(userRole)for(const key of purposeFields)if(key in property)response[key]=wireValue(property[key]);
  if(isRecord(response.preLeased)&&!['owner','admin'].includes(userRole||'')){const {existingTenant:privateTenant,...lease}=response.preLeased;response.preLeased=lease;}
  if(property.listingType==='pre_leased'){response.investment=leaseSummary(property);response.leaseReviewRequired=leaseExpired(property);}
  if(property.structuredAddress){response.address=formatPropertyAddress(property);response.location=response.address;}
  if(!['owner','admin','agent','tenant'].includes(userRole||''))return projectPublicProperty(response,property);
  return userRole==='owner'||userRole==='admin'?response:redactPersonalAddresses(response);
}

export function publicPropertyResponse(property:RecordData) {return propertyResponse(property);}

function projectPublicProperty(full:RecordData,property:RecordData) {
  const allowed=['id','price','city','state','propertyType','propertyCategory','listingType','configuration','carpetArea','constructedArea','plotArea','areaUnit','carpetAreaUnit','constructedAreaUnit','plotAreaUnit','squareFeet','structure','bedrooms','bathrooms','monthlyRent','expectedRent','sellingPrice','rentalStatus','status','isActive','isSold','projectCondition','createdAt','updatedAt'];
  const result:RecordData=Object.fromEntries(allowed.filter(key=>key in full).map(key=>[key,full[key]]));
  // Retain empty legacy keys so existing screens can safely render their defaults.
  for(const key of ['ownerEmail','ownerPhone','tenantName','personName','mobileNumber','primaryNo','ultNo','tenantDetails','specificComments','agreementStartDate','agreementEndDate','agreementPeriod','securityDeposit','paymentDueDate'])result[key]='';
  for(const key of ['tenants','buyers','internalImages','rentSchedule'])result[key]=null;
  if(property.listingType==='pre_leased'){
    const summary=leaseSummary(property);
    result.investment={...Object.fromEntries(['monthlyRentalIncome','annualRentalIncome','grossYield'].filter(key=>Number.isFinite(summary[key])).map(key=>[key,summary[key]])),leaseReviewRequired:summary.leaseReviewRequired,verificationStatus:summary.verificationStatus,...(typeof summary.leaseEndDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(summary.leaseEndDate)?{leaseEndDate:summary.leaseEndDate}:{})};
  }
  // Do not disclose historical object names/URLs or embedded image metadata.
  const cover=Array.isArray(full.images)?full.images[0]:undefined;
  result.images=typeof cover==='string'&&cover ? [mediaId(cover)?cover:legacyFileUrl('properties',String(property.id),'images',0)] : [];
  for(const key of ['configuration','propertyType','propertyCategory','listingType','structure','projectCondition','rentalStatus','status'])if(typeof result[key]==='string')result[key]=publicPropertyText(result[key],property);
  Object.assign(result,publicPropertyLocation(property),{title:publicPropertyTitle(property),description:publicPropertyText(property.description,property)});
  return result;
}
