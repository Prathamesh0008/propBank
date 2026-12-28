import {propertyEmailContext} from '@/lib/email-design';
import {formatPropertyAddress} from '@/lib/property-address';
import {formatDisplayDateTime} from '@/lib/date-format';
import {sameRentSchedule} from '@/lib/rent-resolution';
import {ownerConnectionSummary} from '@/lib/relationship-review';
import 'server-only';
import {createHash} from 'node:crypto';
import type {Transaction} from 'firebase-admin/firestore';
import {COLLECTIONS,getDatabase} from '../firestore';
import {brandedEmail,emailDeliveryId,writeEmailOutbox,type TransactionalEmailEvent} from './transactional-email';
import {isRecord,stringValue as s,type RecordData} from './contracts';
export interface AdminLifecycleEvent {property?:RecordData;participantUIDs?:string[];type:string;propertyId:string;tenantId?:string;actorUID:string;eventId:string;title:string;message:string;email?:boolean;emailDelivery?:TransactionalEmailEvent;destination?:string;changeSummary?:string;changeStatus?:string}
export const adminEmailRequested=(event:AdminLifecycleEvent)=>!!event.emailDelivery||event.email===true||!['property_added','property_pending_approval','agreement_terminated','agreement_termination_submitted','agreement_termination_rejected','agreement_notice_served'].includes(event.type);
export const adminDeliveryStatus=(status:string)=>({pending:'queued',sending:'processing',sent:'provider_accepted',failed:'retryable_failure',exhausted:'exhausted',permanent_failure:'permanent_failure',reconciliation_required:'reconciliation_required',cancelled:'cancelled'}[status]||'queued');
const rows=(v:unknown)=>Array.isArray(v)?v.filter(isRecord):[];
export function propertyLifecycleEvents(id:string,before:RecordData|null,after:RecordData,actorUID:string,eventId:string):AdminLifecycleEvent[]{
 const event=(type:string,title:string,message:string,tenantId='',email=false):AdminLifecycleEvent=>({property:after,participantUIDs:[s(after.ownerUID),...([...rows(before?.tenants),...rows(after.tenants)].filter(t=>t.userUID&&t.linkConfirmationRequired!==true&&(tenantId?t.id===tenantId:type==='rental_terms_changed'&&t.isActive===true)).map(t=>s(t.userUID)))].filter(Boolean),type,title,message,tenantId,propertyId:id,actorUID,eventId:`${eventId}:${type}:${tenantId}`,email});
 const events:AdminLifecycleEvent[]=[];
 if(!before){events.push(event('property_added',after.createdAs==='tenant'?'Tenant Property Added':'New property submitted',after.createdAs==='tenant'?'Owner connection: Awaiting Owner Response':'A property was submitted for administrative review.'));if(after.moderationStatus==='pending_review')events.push(event('property_pending_approval','Property pending approval','A property is awaiting listing approval.'));}
 if(before&&before.moderationStatus!==after.moderationStatus&&after.moderationStatus==='pending_review')events.push(event('property_pending_approval','Property pending approval','Property changes require administrative review.','',true));
 const old=rows(before?.tenants).filter(t=>t.isActive===true),next=rows(after.tenants).filter(t=>t.isActive===true),added=next.filter(t=>!old.some(o=>o.id===t.id)),removed=old.filter(t=>!next.some(o=>o.id===t.id));
 if(!before&&after.createdAs==='tenant')return events;
 if(added.length&&removed.length)events.push(event('tenant_replaced','Tenant replaced','The property tenancy was replaced.',s(added[0].id),true));
 else{for(const t of added)events.push(event('tenant_assigned','Tenant assigned','A tenant assignment was committed.',s(t.id),true));for(const t of removed)events.push(event('tenant_removed','Tenant removed','A tenancy was ended or removed.',s(t.id)));}
 const term=(value:unknown,key:string)=>key==='rentSchedule'?value:String(value??'');
 const fields=['monthlyRent','securityDeposit','paymentDueDate','leaseStartDate','leaseEndDate','rentSchedule'];
 for(const t of next){const prior=old.find(o=>o.id===t.id);if(prior&&fields.some(k=>k==='rentSchedule'?!sameRentSchedule(prior[k],t[k]):term(prior[k],k)!==term(t[k],k)))events.push(event('rental_terms_changed','Rental terms updated','Current tenancy terms changed; review the agreement history.',s(t.id)));}
 if(before&&next.length&&!events.some(e=>e.type==='rental_terms_changed')&&['monthlyRent','securityDeposit','paymentDueDate','agreementStartDate','agreementEndDate','rentSchedule'].some(k=>k==='rentSchedule'?!sameRentSchedule(before[k],after[k]):term(before[k],k)!==term(after[k],k)))events.push(event('rental_terms_changed','Rental terms updated','Current property rental terms changed.'));
 return events;
}
/** All reads are staged before any business writes; delivery is post-commit only. */
export async function stageAdminLifecycle(tx:Transaction,events:AdminLifecycleEvent[]){
 const db=getDatabase(),notifications:Array<{ref:FirebaseFirestore.DocumentReference;data:RecordData}>=[],emails:TransactionalEmailEvent[]=[],actors=new Map<string,RecordData>();
 for(const event of events){const id=createHash('sha256').update(`admin-lifecycle:${event.eventId}`).digest('hex'),ref=db.collection(COLLECTIONS.adminNotifications).doc(id),exists=await tx.get(ref),now=new Date();
  const recipient=(process.env.ADMIN_EMAIL||'').trim().toLowerCase(),configured=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)&&!!process.env.RESEND_API_KEY&&!!process.env.FROM_EMAIL,destination=event.destination||`/admin?tab=properties&propertyId=${encodeURIComponent(event.propertyId)}`;
  const requested=adminEmailRequested(event);
  const property=event.property||(await tx.get(db.collection(COLLECTIONS.properties).doc(event.propertyId))).data();
  if(!actors.has(event.actorUID))actors.set(event.actorUID,(await tx.get(db.collection(COLLECTIONS.users).doc(event.actorUID))).data()||{});
  const actor=actors.get(event.actorUID)!,name=[s(property?.buildingName)||s(property?.title)||'Property',s(property?.unitNumber)].filter(Boolean).join(' - '),address=formatPropertyAddress(property||{})||'Address not recorded';
  const ownerRequest=event.type==='property_added'&&property?.createdAs==='tenant';
  const connectionSummary=ownerRequest?ownerConnectionSummary(property||{},{tenantName:s(actor.name),requestStatus:'Awaiting Owner response',requestedAt:now}):{};
  const reportedOwner=isRecord(property?.reportedOwner)?property.reportedOwner:{};
  const tenantAccount=[['Tenant account UID',event.actorUID],['Tenant email',s(actor.email)],['Tenant phone',s(actor.phoneNumber)]].filter(([,value])=>!!value).map(([label,value])=>`${label}: ${value}`);
  const ownerDetails=[['Reported Owner',s(reportedOwner.personName)||s(reportedOwner.companyName)],['Reported Owner email',s(reportedOwner.email)],['Reported Owner phone',s(reportedOwner.phone)]].filter(([,value])=>!!value).map(([label,value])=>`${label}: ${value}`);
  const connectionDetails=ownerRequest?`\n\n${Object.entries(connectionSummary).map(([key,value])=>`${({propertyName:'Property',propertyType:'Property type',configuration:'Configuration',buildingName:'Building / society',locality:'Locality',city:'City',tenantName:'Tenant',requestStatus:'Request status',requestDate:'Requested'} as Record<string,string>)[key]||key}: ${value}`).join('\n')}\nProperty ID: ${event.propertyId}\n${[...tenantAccount,...ownerDetails].join('\n')}`:'';
  const message=ownerRequest?`Property: ${s(property?.title)||name}. Tenant: ${s(actor.name)||'Name unavailable'}. Owner connection: Awaiting Owner Response.`:event.changeSummary!==undefined?`Property reference: ${event.propertyId}\nUpdated by: ${s(actor.name)||'Authorized account'}\nStatus: ${(event.changeStatus||'updated').replaceAll('_',' ')}\nChanges made:\n${event.changeSummary}`:`${event.message.replace('was committed.','was recorded.').replace('was successfully committed.','was recorded.')} Property: ${name}. Address: ${address}. Requested by: ${s(actor.name)||'Authorized account'} (${actor.role==='admin'?'Administrator':event.actorUID===property?.ownerUID?'Owner':'Tenant'}). ${formatDisplayDateTime(now)}.${connectionDetails}`;
  const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
  const mail:TransactionalEmailEvent=event.emailDelivery||{eventType:`admin.${event.type}`,eventId:event.eventId,propertyId:event.propertyId,recordId:event.tenantId||event.propertyId,recipientRole:'admin',recipientEmail:recipient,templateId:'admin-property-lifecycle',templateVersion:1,subject:`PropBank - ${event.title}`,idempotencyKey:`admin-lifecycle:${event.eventId}`, ...brandedEmail(event.title,event.changeSummary!==undefined?`<p><strong>Changes made</strong></p><p>${escape(event.changeSummary).replaceAll('\n','<br>')}</p>`:`<p>${escape(event.message)}</p>`,event.changeSummary!==undefined?`Changes made:\n${event.changeSummary}`:event.message,{label:'Review property',path:destination},event.changeSummary!==undefined?{rows:[{label:'Property reference',value:event.propertyId},{label:'Updated by',value:s(actor.name)||'Authorized account'},{label:'Status',value:event.changeStatus||'updated',format:'status'}]}:propertyEmailContext(property||{},[{label:'Performed by',value:actor.name},{label:'Role',value:actor.role==='admin'?'Administrator':event.actorUID===property?.ownerUID?'Owner':'Tenant'},{label:'Recorded',value:now,format:'datetime'}],{greeting:'PropBank team'}))};
  const deliveryId=requested&&configured?emailDeliveryId(mail):'';
  const delivery=deliveryId?await tx.get(db.collection(COLLECTIONS.emailDeliveries||'email_deliveries').doc(deliveryId)):null;
  if(!exists.exists)notifications.push({ref,data:{id,type:event.type,title:event.title,message,...(ownerRequest?{tenantPropertySubmission:true,propertyName:s(property?.title)||name,tenantName:s(actor.name),ownerConnectionStatus:'Awaiting Owner Response'}:{}),...(event.participantUIDs?{propertyActivity:true,participantUIDs:[...new Set(event.participantUIDs)]}:{}),propertyId:event.propertyId,tenantId:event.tenantId||'',actorUID:event.actorUID,eventId:event.eventId,destination,lifecycle:true,isRead:false,readByUIDs:[],timestamp:now,createdAt:now,updatedAt:now,emailStatus:!requested?'not_requested':!configured?'unconfigured':adminDeliveryStatus(s(delivery?.data()?.status)),emailDeliveryId:deliveryId}});
  if(deliveryId&&!delivery?.exists&&!event.emailDelivery)emails.push(mail);
 }
 return {events:emails,write:()=>{for(const value of notifications)tx.create(value.ref,value.data);writeEmailOutbox(tx,emails);}};
}
