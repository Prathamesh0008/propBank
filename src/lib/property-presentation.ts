import {localRentDate, resolveRent} from './rent-resolution';
import {validPropertyMoney} from './property-money';
import {confirmedAdminTenants} from './admin-property-views';
type PropertyRecord = Record<string, any>;
/** Compatible reads only. Incoming API monetary validation remains strict. */
export function readStoredPropertyMoney(value:unknown,allowZero=false):number|null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  if(typeof value!=='number'&&typeof value!=='string')return null;
  let text=String(value).trim();
  if(typeof value==='string'&&/^\u20b9?\s*(?:\d+(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,2}(?:,\d{2})*,\d{3}(?:\.\d+)?)$/.test(text))text=text.replace(/[\u20b9,\s]/g,'');
  return validPropertyMoney(text,!allowZero)?Number(text):null;
}
const positive=(value:unknown)=>readStoredPropertyMoney(value);
/** Presentation only: asking prices must never become ledger/contract defaults. */
export function propertyPricing(property: PropertyRecord, day?: string) {
  if (property.listingType === 'manage') return {amount:null, label:'Private management', monthly:false};
  if (['sell','pre_leased'].includes(property.listingType)) return {amount:positive(property.sellingPrice) ?? positive(property.selling_price) ?? positive(property.price), label:'Selling price', monthly:false};
  const active = Array.isArray(property.tenants) ? property.tenants.filter((t:PropertyRecord)=>t.isActive===true) : [];
  const contractual = active.length > 0 || property.rentalStatus === 'rented' || property.isRented === true;
  if (contractual) {
    // Independent contracts have separate amounts; never arbitrarily select the first.
    const amount = active.length > 1 ? null : positive(resolveRent(property, day === undefined ? localRentDate(property) : day, active[0]).amount);
    return {amount, label:active.length > 1 ? 'Multiple tenancy rents' : 'Current contractual monthly rent', monthly:true};
  }
  const asking = positive(property.expectedRent) ?? positive(property.expected_rent);
  const hasHistory = property.agreementStartDate || property.agreementEndDate || property.agreementHistory?.length || property.rentAgreementSnapshots?.length || property.rentSchedule?.length;
  return {amount:asking ?? (!hasHistory ? positive(property.monthlyRent) ?? positive(property.monthly_rent) ?? positive(property.price) : null), label:'Expected monthly asking rent', monthly:true};
}
export function propertyPriceText(property: PropertyRecord) {
  const price = propertyPricing(property);
  if (property.listingType === 'manage') return 'Private management';
  if (price.amount === null) return price.label === 'Multiple tenancy rents' ? price.label : 'Price not recorded';
  return `₹${price.amount.toLocaleString('en-IN')}${price.monthly ? '/month' : ''} · ${price.label}`;
}
/** Tenant workspace pricing uses only that tenant's authorized contract projection. */
export function tenantPropertyPricing(property: PropertyRecord) {
  const contractual=positive(property.tenantContractualRent);
  if(contractual!==null)return {amount:contractual,label:'Current contractual monthly rent'};
  const expected=positive(property.expectedRent)??positive(property.expected_rent);
  return expected===null?null:{amount:expected,label:'Expected monthly rent'};
}
/** Authorized Owner and Tenant workspace cards share the same agreement label. */
export function memberPropertyRent(property: PropertyRecord,day=localRentDate(property)) {
  const terms=property.cardRentTerms;
  const contractual=positive(terms?.amount);
  if(contractual!==null){
    const start=typeof terms.agreementStartDate==='string'?terms.agreementStartDate:'';
    const end=typeof terms.agreementEndDate==='string'?terms.agreementEndDate:'';
    const label=start&&end&&start<=day&&day<=end?'Current contractual monthly rent':start&&start>day?'Agreed monthly rent':'Recorded contractual monthly rent';
    return {amount:contractual,label};
  }
  const expected=positive(property.expectedRent)??positive(property.expected_rent);
  return expected===null?null:{amount:expected,label:'Expected monthly rent'};
}
export function propertyOccupancy(property: PropertyRecord) {
  return confirmedAdminTenants(property).length ? 'Confirmed tenancy' : 'Occupancy unknown';
}

/** Presentation-only status for Admin tables and headers; never infers vacancy from a sale listing. */
export function adminPropertyStatus(property: PropertyRecord): string {
  const saleStatus = String(property.saleStatus || '').trim().toLowerCase();
  const rentalStatus = String(property.rentalStatus || '').trim().toLowerCase();
  const occupancy = String(property.adminOccupancy || '').trim().toLowerCase();
  if (property.isSold === true || saleStatus === 'sold') return 'Sold';
  if (confirmedAdminTenants(property).length > 0 || occupancy === 'occupied' || rentalStatus === 'rented' || property.isRented === true) return 'Rented';
  if (occupancy === 'vacant') return 'Vacant';
  const listingType = String(property.listingType || '').trim().toLowerCase();
  if (listingType === 'sell') return 'For Sale';
  if (listingType === 'sell_rent') return 'For Sale & Rent';
  if (listingType === 'rent') return 'Available for Rent';
  if (listingType === 'pre_leased') return 'Pre-Leased';
  if (listingType === 'manage') return 'Private Management';
  return '';
}

export function propertyAreaText(property: PropertyRecord, key:'carpetArea'|'constructedArea'|'plotArea') {
  const amount=validPropertyMoney(String(property[key]))?Number(property[key]):null;
  return amount===null?'Not recorded':`${amount.toLocaleString('en-IN')} ${property[`${key}Unit`]||property.areaUnit||'sq ft'}`;
}
