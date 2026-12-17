/** Only accept the property-scoped internal URL projected by the notification API. */
export function rentPaymentActivityDestination(notice:{type?:string;propertyId?:string;destination?:string},propertyId:string):string|null{
 if(notice.type!=='rent_payment'||notice.propertyId!==propertyId||typeof notice.destination!=='string')return null;
 const prefix=`/property/${encodeURIComponent(propertyId)}/payments?tenancyId=`;
 if(!notice.destination.startsWith(prefix))return null;
 const value=notice.destination.slice(prefix.length);if(!value||!/^[A-Za-z0-9_%.-]+$/.test(value))return null;
 try{const id=decodeURIComponent(value);return id&&!id.includes('/')&&encodeURIComponent(id)===value?notice.destination:null;}catch{return null;}
}
