import {formatPropertyAddress} from '@/lib/property-address';
import {renderLegacyEmail} from '@/lib/email-legacy';
import {propertyEmailContext} from '@/lib/email-design';
import {propertyPricing} from '@/lib/property-presentation';

import {formatDisplayDate, formatDisplayDateTime} from '@/lib/date-format';
import {sameRentSchedule} from '@/lib/rent-resolution';
import 'server-only';
import { randomUUID } from 'node:crypto';
import { after } from 'next/server';
import { COLLECTIONS, getDatabase } from '../firestore';
import { model, storeModel, wireModel, wireValue, parsePrice, isRecord, stringValue as s, type RecordData } from './contracts';
import { getUser, saveUser } from './users';
import { brandedEmail, stageUserEvent, dispatchNotificationIntents, type UserEvent, type TransactionalEmailEvent } from './transactional-email';
import {sendEmail as sendTransactionalEmail} from './resend';

export interface Email { to:string; subject:string; html:string }
export function escapeHtml(value:string):string {
  const entities:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
  return value.replace(/[&<>"']/g,character=>entities[character]);
}
export type TrustedTemplateHtml={readonly __trustedTemplateHtml:string};
export const trustedTemplateHtml=(html:string):TrustedTemplateHtml=>({__trustedTemplateHtml:html});
export function formatTemplate(template:string,values:Array<string|TrustedTemplateHtml>) {
  if(template.startsWith('propbank-email:'))return renderLegacyEmail(template.slice('propbank-email:'.length),values)?.html||'';
  let index=0;
  return template.replace(/%%|%s|%d/g,token=>{if(token==='%%')return '%';const value=values[index++]??'';return typeof value==='string'?escapeHtml(value):value.__trustedTemplateHtml;});
}
export async function sendEmail(mail:Email,idempotencyKey?:string) {
  return sendTransactionalEmail(mail,idempotencyKey);
}
export async function bestEffort<T>(action:()=>Promise<T>):Promise<T|null> {
  try { return await action(); } catch { return null; }
}
export function queueEmail(mail:Email) {
  if (!mail.to) return;
  after(async()=>{ await bestEffort(()=>sendEmail(mail)); });
}
const entries=(value:unknown):RecordData[]=>Array.isArray(value)?value.filter(isRecord):[];
const fullName=(tenant:RecordData)=>`${s(tenant.firstName)} ${s(tenant.lastName)}`;

async function notify(property:RecordData,type:'property_added'|'want_to_sell'|'want_to_sell_cancelled') {
  const owner=await bestEffort(()=>getUser(s(property.ownerUID)));
  const tenant=entries(property.tenants)[0] || {};
  const now=new Date();
  const added=type==='property_added';
  const cancelled=type==='want_to_sell_cancelled';
  const notification=model('AdminNotification',{
    id:randomUUID(),type,
    title:added?'New Property Added':cancelled?'Property Owner Cancelled Sell Request':'Property Owner Wants to Sell',
    message:added&&property.createdAs==='tenant'?`Tenant supplied rental property "${s(property.title)}"; owner details await verification.`:added?`New property "${s(property.title)}" has been added by owner: ${s(property.ownerName)}`:cancelled?`Property owner ${s(property.ownerName)} has cancelled the request to sell property: ${s(property.title)}`:`Property owner ${s(property.ownerName)} wants to sell property: ${s(property.title)}`,
    propertyId:property.id,ownerId:property.ownerUID,ownerName:property.ownerName,
    ownerPhone:added?property.ownerPhone:owner?.phoneNumber||'',
    ownerEmail:added?property.ownerEmail:property.ownerEmail||owner?.email||'',ownerRole:owner?.role||'',
    tenantName:entries(property.tenants).length?fullName(tenant):'',tenantEmail:tenant.email||'',tenantPhone:tenant.phone||'',
    buyers:entries(property.buyers).length?JSON.stringify(entries(property.buyers).map(b=>wireModel('BuyerInfo',b))):'',
    ...(added?{propertyTitle:property.title,propertyAddress:formatPropertyAddress(property),propertyListingType:property.listingType}:{}),
    timestamp:new Date(Math.floor(now.getTime()/1000)*1000),isRead:false,priority:added||cancelled?'medium':'high',createdAt:now,updatedAt:now,
  });
  await getDatabase().collection(COLLECTIONS.adminNotifications).doc(s(notification.id)).set(storeModel('AdminNotification',notification));
}
async function linkUsers(property:RecordData,tenants:RecordData[]) {
  for (const tenant of tenants) {
    if (!s(tenant.userUID)) continue;
    await bestEffort(async()=>{
      const user=await getUser(s(tenant.userUID));
      if (!user) return;
      Object.assign(user,{rentedPropertyId:property.id,rentedPropertyOwnerId:property.ownerUID,rentedPropertyOwnerName:property.ownerName,updatedAt:new Date()});
      await saveUser(user);
    });
  }
}
function tenantAddedEvents(property:RecordData,previous:RecordData[],tenants:RecordData[]) {
 const events:UserEvent[]=[];
  const oldEmails=new Set(previous.map(t=>s(t.email).trim().toLowerCase()).filter(Boolean));
  for (const tenant of tenants) {
    const email=s(tenant.email);
    if ((email.trim() && oldEmails.has(email.trim().toLowerCase())) || (tenant.isActive!==true && tenant.isActive!=='true')) continue;
    if (![tenant.email,tenant.firstName,tenant.lastName,tenant.phone].some(v=>s(v).trim())) continue;
    const tenantUID=s(tenant.userUID);if(!tenantUID||tenant.linkConfirmationRequired===true)continue;
    events.push({emailContext:propertyEmailContext(property,[],{status:'Assigned'}),eventType:'tenancy.tenant_assigned',eventId:`${s(property.id)}:${s(tenant.id)||tenantUID}:property-effect-assigned`,recipients:[...(property.ownerUID?[{uid:s(property.ownerUID),role:'owner',name:s(property.ownerName)}]:[]),{uid:tenantUID,role:'tenant',name:fullName(tenant).trim()}],propertyId:s(property.id),recordId:s(tenant.id)||s(property.id),templateId:'tenant-assigned',subject:'Tenant assignment confirmed',title:'Tenant relationship updated',bodyHtml:`<p>A tenant was assigned to <strong>${escapeHtml(s(property.title))}</strong>.</p>`,bodyText:`A tenant was assigned to ${s(property.title)}.`,action:{label:'View rental details',path:`/manage-property/${s(property.id)}`}});
  }
 return events;
}
export async function propertyCreatedEffects(property:RecordData) {
  // Submission notifications are persisted atomically by writeProperty.
  const tenants=entries(property.tenants);
  if(property.createdAs==='tenant')return;
  if (tenants.length) {

    await linkUsers(property,tenants);
  }
}
export async function propertyUpdatedEffects(before:RecordData,property:RecordData,updates:RecordData) {
  const previous=entries(before.tenants);
  const tenants=entries(property.tenants);
  if (Array.isArray(updates.tenants)) {
    const raw=entries(updates.tenants);
    await linkUsers(property,raw);

  }
  if (typeof updates.wantToSell==='boolean' && updates.wantToSell!==before.wantToSell) await bestEffort(()=>notify(property,updates.wantToSell?'want_to_sell':'want_to_sell_cancelled'));


}

export function propertyNotificationEvents(property:RecordData,submitter:RecordData,status='pending_review'):TransactionalEmailEvent[] {
  const id=s(property.id),revision=Number(property.moderationRevision||1),submitted=status==='pending_review';
  const subject=(submitted?'Property Submitted for Review':status==='approved'?'Property Approved':'Property Review Update')+' — '+s(property.title);
  const make=(role:string,uid:string,email:string,path:string):TransactionalEmailEvent=>{
    const heading=submitted&&role==='admin'?'PropBank \u2013 New Property Submitted for Review':subject;
    const explanation=role==='admin'?'A property submission is ready for review. Check its details and take the appropriate moderation action.':submitted?'Your property information has been submitted for review. Publication follows approval.':status==='approved'?'The property review is complete. Open PropBank to review its current listing status.':status==='changes_requested'?'Please review the feedback and update your property information.':'The property was not approved. Review the feedback before making changes.';
    const price=propertyPricing(property);
    return {eventType:submitted?'property.submitted':`property.${status}`,eventId:`property:${id}:${revision}:${status}`,recipientUID:uid,recipientRole:role,recipientEmail:email,propertyId:id,recordId:id,templateId:'property-review',templateVersion:1,subject:heading,
      ...brandedEmail(heading,`<p>${escapeHtml(explanation)}</p>`,explanation,{label:role==='admin'?'Review property':submitted?'View Submitted Property':status==='approved'?'View Property':'Review Required Changes',path:role!=='admin'&&['rejected','changes_requested'].includes(status)?'/edit-property/'+encodeURIComponent(id):path},propertyEmailContext(property,[{label:'Purpose',value:property.listingType,format:'status'},{label:price.label,value:price.amount,format:'money'},{label:'Review feedback',value:property.moderationReason},{label:'Submitted by',value:role==='admin'?submitter.name:undefined},{label:'Customer email',value:role==='admin'?submitter.email:undefined},{label:'Customer phone',value:role==='admin'?submitter.phoneNumber:undefined},{label:'Submitted',value:property.moderationSubmittedAt||property.createdAt,format:'datetime'},{label:'Reviewed',value:property.moderationReviewedAt,format:'datetime'}],{greeting:role==='admin'?'PropBank team':s(submitter.name),status}))};
  };
  const events=[make('owner',s(submitter.uid),s(submitter.email),`/property/${encodeURIComponent(id)}`)];
  if(submitted)events.push(make('admin','',(process.env.ADMIN_EMAIL||'').trim().toLowerCase(),`/admin?tab=properties&propertyId=${encodeURIComponent(id)}`));
  return events;
}

export async function stagePropertyParticipantEvents(tx:FirebaseFirestore.Transaction,before:RecordData|null,property:RecordData,updates:RecordData){
 const previous=entries(before?.tenants),tenants=entries(property.tenants),events=property.createdAs==='tenant'?[]:tenantAddedEvents(property,previous,tenants);
  const termsChanged=['monthlyRent','securityDeposit','paymentDueDate','agreementStartDate','agreementEndDate','rentSchedule'].some(field=>field in updates&&(field==='rentSchedule'?!sameRentSchedule(updates[field],before?.[field]):JSON.stringify(updates[field])!==JSON.stringify(before?.[field])))||Array.isArray(updates.tenants)&&tenants.some(tenant=>{const old=previous.find(entry=>entry.id===tenant.id);return old&&['monthlyRent','securityDeposit','paymentDueDate','leaseStartDate','leaseEndDate','rentSchedule'].some(field=>(field==='rentSchedule'?!sameRentSchedule(tenant[field],old[field]):JSON.stringify(tenant[field])!==JSON.stringify(old[field])));});
 const effectiveNotice='rentSchedule'in updates&&!sameRentSchedule(updates.rentSchedule,before?.rentSchedule)?` Schedule changes take effect from ${formatDisplayDate(property.rentEffectiveFrom, {}, 'the authorized effective date')}; review the dated rent periods in your property details.`:'';
 if(before&&termsChanged)events.push({emailContext:propertyEmailContext(property,[{label:'Effective from',value:property.rentEffectiveFrom,format:'date'},{label:'Current contractual monthly rent',value:propertyPricing(property).label==='Current contractual monthly rent'?propertyPricing(property).amount:undefined,format:'money'},{label:'Security deposit',value:property.securityDeposit,format:'money'},{label:'Rent due day',value:property.paymentDueDate}]),eventType:'tenancy.rental_terms_updated',eventId:`${s(property.id)}:${String(wireValue(property.updatedAt))}:terms`,recipients:[...(property.ownerUID?[{uid:s(property.ownerUID),role:'owner',name:s(property.ownerName)}]:[]),...tenants.filter(tenant=>tenant.isActive===true&&tenant.linkConfirmationRequired!==true&&tenant.userUID).map(tenant=>({uid:s(tenant.userUID),role:'tenant'}))],propertyId:s(property.id),recordId:s(property.id),templateId:'rental-terms-updated',subject:'Rental terms updated',title:'Rental terms updated',bodyHtml:`<p>The rental terms for <strong>${escapeHtml(s(property.title))}</strong> were updated.${escapeHtml(effectiveNotice)}</p>`,bodyText:`The rental terms for ${s(property.title)} were updated.${effectiveNotice}`,action:{label:'View rental details',path:`/manage-property/${s(property.id)}`}});
 for(const old of previous.filter(t=>t.isActive===true&&!tenants.some(n=>n.id===t.id&&n.isActive===true)))events.push({eventType:'tenancy.tenant_removed',eventId:`${s(property.id)}:${s(old.id)}:${String(wireValue(property.updatedAt))}:removed`,recipients:[...(property.ownerUID?[{uid:s(property.ownerUID),role:'owner',name:s(property.ownerName)}]:[]),...(old.userUID?[{uid:s(old.userUID),role:'former_tenant'}]:[])],propertyId:s(property.id),recordId:s(old.id),templateId:'tenant-removed',subject:'Tenant relationship ended',bodyHtml:'<p>The tenancy relationship was ended. Review your property history.</p>',bodyText:'The tenancy relationship was ended. Review your property history.',action:{label:'View property',path:`/manage-property/${s(property.id)}`}});
 const staged=[];for(const event of events)staged.push(await stageUserEvent(tx,event));return {ids:staged.map(i=>i.id),write:()=>staged.forEach(i=>i.write())};
}
