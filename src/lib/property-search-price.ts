import {readStoredPropertyMoney} from './property-presentation';
export type SearchPriceRange={min:number;max:number;maxSet?:boolean};
export const purchasePricePresets=[10000000,15000000,20000000,30000000,50000000,75000000,100000000,150000000,200000000,500000000];
export const rentalPricePresets=[10000,20000,30000,50000,75000,100000,150000,200000,300000,500000];
export const formatSearchPrice=(value:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(value);
export const pricePresetLabel=(value:number)=>'\u20b9'+(value>=10000000?value/10000000+' Cr':value>=100000?value/100000+' L':value/1000+'K');
/** Existing public API price projection; no deposit, raw expected-rent or rental-income fallback. */
export function publicSearchPrice(property:Record<string,any>,type?:string){
 const kind=property.listingType==='rent'?'rent':['sell','pre_leased','sell_rent'].includes(property.listingType)?'buy':type;
 return kind==='rent'?('price' in property&&property.price!==null&&property.price!==undefined&&String(property.price).trim()!==''?readStoredPropertyMoney(property.price):readStoredPropertyMoney(property.monthlyRent)??readStoredPropertyMoney(property.monthly_rent)):readStoredPropertyMoney(property.sellingPrice)??readStoredPropertyMoney(property.selling_price)??readStoredPropertyMoney(property.price);
}
export function matchesSearchPrice(property:Record<string,any>,type:string,range:SearchPriceRange){
 const maxSet=range.maxSet??range.max>0;if(!range.min&&!maxSet)return true;
 if(!Number.isFinite(range.min)||!Number.isFinite(range.max)||range.min<0||range.max<0||maxSet&&range.min>range.max)return false;
 const amount=publicSearchPrice(property,type);return amount!==null&&amount>=range.min&&(!maxSet||amount<=range.max);
}
