import 'server-only';
import {createHash,randomUUID} from 'node:crypto';
import {hasEligibleAgreement} from '@/lib/agreement-eligibility';
import {propertyEmailContext} from '@/lib/email-design';
import {getDatabase,COLLECTIONS} from '../firestore';
import {ApiError,jsonResponse} from '../http';
import {authorizedOwnerUID} from '../permissions';
import type {AuthenticatedUser} from '../auth';
import {wireValue,isRecord,stringValue as s,type RecordData} from './contracts';
import {stageUserEvent,dispatchNotificationIntents,dispatchEmailOutbox,type TransactionalEmailEvent} from './transactional-email';
import {epoch} from './domain-contracts';
import {stageAdminLifecycle} from './admin-lifecycle';

export const RENEWAL_CONSENT_ACTIONS=['request-consent','accept-consent','reject-consent'];
const active=(p:RecordData):RecordData[]=>Array.isArray(p.tenants)?p.tenants.filter((t:RecordData)=>t.isActive===true):[];
/** Resolve exact verified relationships; never infer a counterparty from email or the first tenant. */
export async function renewalParties(tx:FirebaseFirestore.Transaction,p:RecordData,id:string,user:AuthenticatedUser,selectedId?:string):Promise<RecordData>{
 if(user.uid!==authorizedOwnerUID(p)&&user.role!=='admin'&&!active(p).some(t=>t.userUID===user.uid))throw new ApiError(403,'Only this agreement owner or tenant may use renewal');
 if(!hasEligibleAgreement(p))throw new ApiError(409,'An eligible active rental agreement is required');
 const rows=active(p),page=await tx.get(getDatabase().collection(COLLECTIONS.tenants).where('propertyId','==',id).limit(101));
 if(page.docs.length>100)throw new ApiError(409,'Review tenancy history before renewing');
 if(rows.length>1&&!selectedId)throw new ApiError(409,'Select the tenancy to renew');
 const embedded=selectedId?rows.find(t=>t.id===selectedId):rows.length===1?rows[0]:undefined;
 const snapshot=embedded&&page.docs.find(doc=>doc.id===embedded.id),tenant=snapshot?.data();
 if(!embedded||!tenant||tenant.propertyId!==id||tenant.ownerUID!==p.ownerUID||tenant.isActive!==true||tenant.linkConfirmationRequired===true||embedded.linkConfirmationRequired===true||!tenant.userUID||tenant.userUID!==embedded.userUID)throw new ApiError(409,'A confirmed canonical tenancy is required; ask Admin to review this agreement');
 if(user.uid!==authorizedOwnerUID(p)&&user.uid!==tenant.userUID&&user.role!=='admin')throw new ApiError(403,'Only this agreement owner or tenant may use renewal');
 if(rows.length>1)throw new ApiError(409,'Multiple active tenancies require tenancy-specific agreement review; existing agreements have not changed');
 if(tenant.userUID===authorizedOwnerUID(p))throw new ApiError(409,'Owner and tenant must be separate parties');
 for(const uid of [authorizedOwnerUID(p),tenant.userUID]){
  if(typeof uid!=='string'||!uid||uid.includes('/'))throw new ApiError(409,'Agreement account binding requires review');
  const profile=await tx.get(getDatabase().collection(COLLECTIONS.users).doc(uid));
  if(!profile.exists||profile.data()?.isActive===false)throw new ApiError(409,'An agreement account is unavailable; ask Admin to review');
 }

 for(const doc of page.docs){const t=doc.data();if(t.isActive===true&&doc.id!==snapshot!.id)throw new ApiError(409,'Canonical tenancy records changed; ask Admin to review');}
 return {...tenant,id:snapshot!.id};
}
export function renewalBinding(p:RecordData,t:RecordData){return createHash('sha256').update(JSON.stringify({owner:authorizedOwnerUID(p),tenantId:t.id,tenantUID:t.userUID,agreementId:t.agreementId||p.agreementId||'',rentTermsVersion:Number(p.rentTermsVersion||0),tenancyRevision:Number(p.tenancyRevision||0),tenantRentTermsVersion:Number(t.rentTermsVersion||0),terms:['monthlyRent','securityDeposit','paymentDueDate','agreementPeriod','agreementStartDate','agreementEndDate','noticePeriod','lockInPeriod','escalationPercentage','escalationAmount','maintenanceToBePaidBy'].map(k=>[k,p[k]??'',t[k]??'']),leaseStart:t.leaseStartDate||'',leaseEnd:t.leaseEndDate||'',schedule:p.rentSchedule||[],tenantSchedule:t.rentSchedule||[]})).digest('hex');}
export function requireRenewalPermission(p:RecordData,t:RecordData,request:RecordData,requestId:unknown){
 if(request.kind!=='renewal'||request.status!=='pending'||request.id!==requestId||request.consentStatus!=='accepted'||request.acceptedBy!==request.counterpartUID||!['preparation','proposal'].includes(s(request.phase))||request.propertyId!==p.id||request.tenancyId!==t.id||request.ownerUID!==authorizedOwnerUID(p)||request.tenantUID!==t.userUID||request.baseAgreementBinding!==renewalBinding(p,t)||!request.expiresAt||!(epoch(request.expiresAt)>Date.now()))throw new ApiError(409,'Current counterpart consent is required before preparing or approving renewal terms');
 if(![authorizedOwnerUID(p),t.userUID].includes(request.requestedBy)||request.counterpartUID!==(request.requestedBy===authorizedOwnerUID(p)?t.userUID:authorizedOwnerUID(p)))throw new ApiError(409,'Renewal parties changed; request consent again');
}
export async function renewalConsent(user:AuthenticatedUser,req:RecordData){
 const id=s(req.propertyId),action=s(req.action),db=getDatabase(),ref=db.collection(COLLECTIONS.properties).doc(id);
 if(Object.keys(req).some(k=>!['propertyId','action','requestId','tenancyId','expectedRentTermsVersion','expectedTenancyRevision'].includes(k)))throw new ApiError(400,'Consent requests must not contain renewal terms');
 let intents:string[]=[],adminEmails:TransactionalEmailEvent[]=[];
 const updated=await db.runTransaction(async tx=>{
  intents=[];adminEmails=[];
  const doc=await tx.get(ref);if(!doc.exists)throw new ApiError(404,'Property not found');
  const p:RecordData={...doc.data(),id};const current=isRecord(p.agreementRequest)?p.agreementRequest:null;
  const t=await renewalParties(tx,p,id,user,s(req.tenancyId)||s(current?.tenancyId));
 if(user.uid!==authorizedOwnerUID(p)&&user.uid!==t.userUID)throw new ApiError(403,'Only an agreement party may request or give consent');
  if(req.expectedRentTermsVersion!==undefined&&req.expectedRentTermsVersion!==Number(p.rentTermsVersion||0)||req.expectedTenancyRevision!==undefined&&req.expectedTenancyRevision!==Number(p.tenancyRevision||0))throw new ApiError(409,'Agreement changed; refresh before continuing','AGREEMENT_REVISION_CONFLICT');
  const history=Array.isArray(p.agreementHistory)?p.agreementHistory:[];if(history.length>=500)throw new ApiError(409,'Agreement history limit reached');
  const now=new Date();let next:RecordData,kind:string,recipient:string;
  if(action==='request-consent'){
   if(req.requestId&&req.requestId!==current?.id)throw new ApiError(409,'Agreement request changed');
   const live=current?.status==='pending'&&(!current.expiresAt||epoch(current.expiresAt)>now.getTime());
   if(live&&current.kind!=='renewal')throw new ApiError(409,'Resolve the pending agreement request first');
   if(live&&current.consentStatus&&current.baseAgreementBinding===renewalBinding(p,t)){
    if(current.requestedBy===user.uid&&current.baseAgreementBinding===renewalBinding(p,t))return p;
    throw new ApiError(409,'A renewal request already exists. Review that request instead');
   }
   const legacy=live&&current?.kind==='renewal'&&!current.consentStatus?current:null;
   next={...(legacy||{}),id:legacy?.id||randomUUID(),kind:'renewal',status:'pending',phase:'consent',consentStatus:'pending',propertyId:id,tenancyId:t.id,ownerUID:authorizedOwnerUID(p),tenantUID:t.userUID,requestedBy:user.uid,requestedAt:now,counterpartUID:user.uid===authorizedOwnerUID(p)?t.userUID:authorizedOwnerUID(p),baseRentTermsVersion:Number(p.rentTermsVersion||0),baseTenancyRevision:Number(p.tenancyRevision||0),baseAgreementBinding:renewalBinding(p,t),expiresAt:new Date(now.getTime()+14*24*60*60*1000),...(legacy?{proposedBy:legacy.proposedBy||legacy.requestedBy}:{})};
   kind='requested';recipient=s(next.counterpartUID);
  }else{
   if(!current||current.id!==req.requestId||current.kind!=='renewal'||current.propertyId!==id||current.tenancyId!==t.id||current.counterpartUID!==user.uid||current.ownerUID!==authorizedOwnerUID(p)||current.tenantUID!==t.userUID)throw new ApiError(403,'Only the intended counterpart may respond to this renewal request');
   if(current.baseAgreementBinding!==renewalBinding(p,t)||!current.expiresAt||!(epoch(current.expiresAt)>now.getTime()))throw new ApiError(409,'This renewal request is expired or the agreement has changed');
   if(action==='accept-consent'&&current.consentStatus==='accepted'&&current.status==='pending')return p;
   if(action==='reject-consent'&&current.consentStatus==='rejected'&&current.status==='rejected')return p;
   if(current.status!=='pending'||current.consentStatus!=='pending'||current.phase!=='consent')throw new ApiError(409,'Renewal request has already been decided');
   const accept=action==='accept-consent';
   next={...current,status:accept?'pending':'rejected',consentStatus:accept?'accepted':'rejected',phase:accept?(isRecord(current.terms)?'proposal':'preparation'):'consent',...(accept?{acceptedBy:user.uid,acceptedAt:now}:{resolvedBy:user.uid,resolvedAt:now})};kind=accept?'accepted':'rejected';recipient=s(current.requestedBy);
  }
  const path=`/renew-agreement/${encodeURIComponent(id)}?request=${encodeURIComponent(s(next.id))}`,eventId=`renewal-consent:${id}:${next.id}:${kind}`;
  const role=recipient===p.ownerUID?'owner':'tenant',initiatedRole=next.requestedBy===p.ownerUID?'Owner':'Tenant';
  const description=`Renewal request ${kind}. Initiated by ${initiatedRole}. Consent begins renewal preparation only; final terms require separate approval.`;
  const participant=await stageUserEvent(tx,{actorUID:user.uid,eventType:`agreement.renewal_consent_${kind}`,eventId,recipients:[{uid:recipient,role}],propertyId:id,recordId:s(next.id),templateId:'agreement-activity',subject:`Agreement renewal request ${kind}`,title:`Agreement renewal request ${kind}`,bodyHtml:`<p>${description}</p>`,bodyText:description,action:{label:'Review renewal request',path},emailContext:propertyEmailContext(p,[{label:'Initiated by',value:initiatedRole},{label:'Requested',value:next.requestedAt,format:'datetime'},{label:'Recorded',value:now,format:'datetime'}],{status:kind,nextStep:'Review the renewal request in PropBank. This is not approval of final contractual terms.'})});
  const admin=await stageAdminLifecycle(tx,[{property:p,participantUIDs:[s(p.ownerUID),s(t.userUID)],type:`agreement_renewal_consent_${kind}`,propertyId:id,tenantId:s(t.id),actorUID:user.uid,eventId,title:`Renewal request ${kind}`,message:description,destination:path}]);
  intents=[participant.id];adminEmails=admin.events;
  participant.write();admin.write();tx.update(ref,{agreementRequest:next,agreementHistory:[...history,{id:eventId,kind:'renewal',action:`consent_${kind}`,actorUID:user.uid,at:now,requestId:next.id,tenancyId:t.id,request:next,...(current&&action==='request-consent'?{previousRequest:current}:{})}],updatedAt:now});
  return {...p,agreementRequest:next};
 });
 dispatchNotificationIntents(intents);if(adminEmails.length)dispatchEmailOutbox(adminEmails);
 return jsonResponse({success:true,property:wireValue(updated),request:wireValue(updated.agreementRequest)});
}
