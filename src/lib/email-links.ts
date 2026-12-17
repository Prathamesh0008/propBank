import {safeAuthNext} from './auth-navigation';
export type TransactionalAction={label:string;path:string};
const record=(value:unknown)=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value)?value:'';
/** Opaque support target only: not a claim credential or an account/property identifier. */
export function invitationReviewPath(claimId:unknown,registered:boolean){
 const target=typeof claimId==='string'&&/^[a-f0-9]{64}$/.test(claimId)?'?connection='+claimId.slice(0,16):'';
 const next='/manage-property'+target+'#pending-connections';
 return registered?next:'/auth?mode=register&next='+encodeURIComponent(next);
}
export function validatedEmailPath(value:unknown):string {
 if(typeof value!=='string'||/[\\\r\n]/.test(value)||/[?&](?:token|code|secret|password|email|uid|api_key)=/i.test(value))return '';
 if(value.startsWith('/auth?')){try{const u=new URL(value,'https://propbank.invalid');const next=safeAuthNext(u.searchParams.get('next'));return u.pathname==='/auth'&&u.searchParams.get('mode')==='register'&&next&&validatedEmailPath(next)?'/auth?mode=register&next='+encodeURIComponent(next):'';}catch{return '';}}
 try{const url=new URL(value,'https://propbank.invalid');if([...url.searchParams.keys()].some(key=>/^(token|code|secret|password|email|uid|api_key)$/i.test(key)))return '';}catch{return '';}
 if(/%(?:2f|5c|0a|0d)/i.test(value.split(/[?#]/)[0]))return '';
 const path=safeAuthNext(value);return /^\/(?:admin(?:[?#]|$)|manage-property(?:[/?#]|$)|(?:property|edit-property|attach-documents|renew-agreement)\/|my-account(?:[?#]|$)|visit-planner(?:[?#]|$)|support(?:[?#]|$))/.test(path)?path:'';
}
/** Existing pages and supported section anchors only. No authorization decisions. */
export function transactionalAction(event:string,role:string,propertyId?:string,recordId?:string,original?:TransactionalAction):TransactionalAction|undefined {
 const p=record(propertyId),r=record(recordId),hub=p?'/manage-property/'+p:'';
 if(/^agreement\.renewal_/.test(event)&&p)return {label:'Review agreement renewal',path:'/renew-agreement/'+p+(r?'?request='+r:'')};
 if(/^(?:admin\.)?document\./.test(event)&&p)return {label:'View document',path:'/attach-documents/'+p+(r?'?document='+r:'')};
 if(role==='admin'){
  if(/^negotiation\./.test(event))return {label:'Review offer',path:'/admin?tab=offers'+(r?'&offer='+r:'')};
  if(/^enquiry\./.test(event))return {label:'Review enquiry',path:'/admin?tab=enquiries'+(r?'&enquiry='+r:'')};
  if(/^visit\./.test(event))return {label:'Review visit',path:'/admin?tab=visits'+(r?'&visit='+r:'')};
  if(/^maintenance\.|^admin\.maintenance\./.test(event))return {label:'Review service request',path:'/admin?tab=service-requests'+(r?'&request='+r:'')};
  return original?.path.startsWith('/admin')?original:{label:'Review in Admin Portal',path:p?'/admin?tab=properties&propertyId='+p:'/admin?tab=notifications'};
 }
 if(/^user\.|^agent\./.test(event))return {label:'Review your account',path:'/my-account'};
 if(/^visit\./.test(event))return role==='owner'&&hub?{label:'View property visits',path:hub+'#visits'}:{label:'Review visit',path:'/visit-planner'+(r?'?visit='+r:'')};
 if(/^enquiry\./.test(event)&&role==='agent')return {label:'Review assigned enquiry',path:'/manage-property'+(r?'?enquiry='+r:'')+'#assigned-enquiries'};
 if(/^negotiation\./.test(event))return {label:'Review offer',path:role==='owner'&&hub?hub+(r?'?offer='+r:'')+'#negotiation':'/manage-property'+(r?'?offer='+r:'')+'#assigned-offers'};
 if(!hub)return original;
 if(event==='tenancy.rent_payment_requested'||event==='tenancy.rent_payment_reviewed')return {label:'View rent payments',path:'/property/'+p+'/payments'};
 if(/^relationship\.|^tenancy\.tenant/.test(event))return {label:/linked/.test(event)?'View My Tenancy':'Review tenancy',path:hub+'#relationships'};
 const section=/^agreement\./.test(event)?'agreement':/^rent\.|^tenancy\.rental/.test(event)?'overview':/^maintenance\./.test(event)?'maintenance':/^document\./.test(event)?'documents':/^inspection\./.test(event)?'inspection':/^review\./.test(event)?'reports':/^owner_verification\./.test(event)?'relationships':'activity';
 return {label:original?.label||'Review property details',path:hub+(/^maintenance\./.test(event)&&r?'?request='+r:'')+'#'+section};
}

export function emailRecordTarget(search:string,key:string){try{return record(new URLSearchParams(search).get(key));}catch{return '';}}
export function emailConnectionTarget(search:string){const value=emailRecordTarget(search,'connection');return /^[a-f0-9]{16}$/.test(value)?value:'';}
