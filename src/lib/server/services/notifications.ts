import {publicPropertyTitle,formatPublicPropertyLocation} from '@/lib/public-property-location';
import {publicPropertyText} from '@/lib/public-unit-privacy';
import {formatPropertyAddress} from '@/lib/property-address';
import {publicListing} from '../../listing-policy';
import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { getDatabase, COLLECTIONS } from '../firestore';
import { AccessError,type AuthenticatedUser } from '../auth';
import {prepareFile,saveMediaRecord,prepareMediaBindings,restoreFileReferences} from './media';
import {persistInquiry} from './enquiry-protection';
import { authorizedOwnerUID, requireAdmin, requireSelfOrAdmin, requireOwnerOrAdmin } from '../permissions';
import { ApiError, jsonResponse, plainError } from '../http';
import { model, storeModel, wireModel, stringValue as s, type RecordData } from './contracts';
import { identity, propertyMember, readModel, readObject, knownFields, parseRFC3339, firestoreTime, goTimeString, epoch } from './domain-contracts';
import { getProperty } from './properties';
import { getUser } from './users';
import { invalidateAdminUnreadCount } from './admin-directories';
import { bestEffort, escapeHtml } from './property-effects';
import {brandedEmail,dispatchEmailOutbox,stageUserEvent,dispatchNotificationIntents,type TransactionalEmailEvent} from './transactional-email';
import { inquiryMailEvent } from './group2-mail';
import { indianMobile } from '../../indian-phone';
import { indiaCalendarDate, indiaLocalDateTime } from '../../form-validation';
import { validBhk, parseBhkSelections, serializeBhkSelections } from '@/lib/property-bhk';
import { PROPERTY_STRUCTURES } from '@/lib/property-category';
const collection=()=>getDatabase().collection(COLLECTIONS.adminNotifications);
export async function createNotification(input:RecordData,actor?:AuthenticatedUser) {
  const req=model('CreateAdminNotificationRequest',input);const now=new Date();
  const valid=parseRFC3339(req.timestamp);
  const notification=model('AdminNotification',{...req,id:randomUUID(),timestamp:valid?goTimeString(req.timestamp):now,priority:req.priority||'medium',createdAt:now,updatedAt:now});
  const data={...storeModel('AdminNotification',notification),timestamp:valid?firestoreTime(req.timestamp):now,...(input.relatedId?{relatedId:input.relatedId}:{})};
  if(actor)await saveMediaRecord(COLLECTIONS.adminNotifications,s(notification.id),data,actor,true);else await collection().doc(s(notification.id)).create(data);return notification;
}
export async function createNotificationOnce(input:RecordData,idempotencyKey:string) {
  const req=model('CreateAdminNotificationRequest',input),now=new Date(),id=createHash('sha256').update(idempotencyKey).digest('hex'),ref=collection().doc(id);
  let notification:RecordData|null=null;
  await getDatabase().runTransaction(async tx=>{const existing=await tx.get(ref);if(existing.exists){notification=model('AdminNotification',existing.data()!);return;}const valid=parseRFC3339(req.timestamp),value=model('AdminNotification',{...req,id,timestamp:valid?goTimeString(req.timestamp):now,priority:req.priority||'medium',createdAt:now,updatedAt:now,isRead:false}),data={...storeModel('AdminNotification',value),timestamp:valid?firestoreTime(req.timestamp):now,...(input.relatedId?{relatedId:input.relatedId}:{})};tx.create(ref,data);notification=value;});
  return notification!;
}
export async function postNotification(request:Request) {
  let req:RecordData;try{req=await readModel(request,'CreateAdminNotificationRequest',64<<10);}catch{return plainError('Invalid request body',400);}
  let actor:AuthenticatedUser|undefined;let publicEnquiryTitle='Property',publicEnquiryAddress='Location available on request';let publicEnquiryProperty:RecordData={};
  const publicInquiry=req.type==='general_inquiry'&&!req.userId&&!request.headers.get('Authorization');
  const allowed=['general_inquiry','property_enquiry','service_request','other_service_request','legal_service_request','want_to_sell','want_to_sell_cancelled'];
  if(!publicInquiry) {
    const user=await identity(request);actor=user;if(req.userId)requireSelfOrAdmin(user,s(req.userId));
    if(user.role!=='admin'&&!allowed.includes(s(req.type)))throw new AccessError(403,'Internal notification types are server controlled');
    req.userId=user.uid;
    const profile=await getUser(user.uid);req.userName=profile?.name||'';req.userEmail=user.token.email||'';req.userPhone=profile?.phoneNumber||'';
    if(req.propertyId&&['want_to_sell','want_to_sell_cancelled'].includes(s(req.type))) {const property=await getProperty(s(req.propertyId));requireOwnerOrAdmin(user,property||{});}
    if(req.propertyId&&['service_request','document_upload','other_service_request','legal_service_request'].includes(s(req.type))&&!await propertyMember(user,s(req.propertyId)))throw new ApiError(404,'Property not found');
  }
  if(req.type==='property_enquiry'&&req.propertyId) {const property=await getProperty(s(req.propertyId));if(!property||property.listingType==='manage')throw new ApiError(404,'Available property not found');if(!publicListing(property)&&actor)await propertyMember(actor,s(req.propertyId));}
  if(req.type==='general_inquiry') {
    req.userName=s(req.userName).trim();req.userEmail=s(req.userEmail).trim().toLowerCase();
    const location=s(req.location).trim();
    if(!location||location.length>160)throw new ApiError(400,'Enter a city or preferred locality (160 characters or fewer)');
    req.location=location;
    const normalizedPhone=indianMobile(s(req.userPhone));if(!normalizedPhone)throw new ApiError(400,'Enter a valid Indian mobile number');req.userPhone=normalizedPhone;
    req.propertyId='';req.serviceImage='';req.adminImage='';
    if(s(req.message).length>4000||s(req.title).length>200)throw new ApiError(400,'Enquiry details exceed the allowed size');
    if(!['buy','rent','sell'].includes(s(req.inquiryType))||!['residential','commercial','industrial'].includes(s(req.propertyType))||!s(req.userName).trim()||s(req.userName).length>100||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s(req.userEmail))||s(req.userEmail).length>320)throw new ApiError(400,'Valid inquiry type, property type, name, email and phone are required');
    const bhkRaw=s(req.bhk).trim();
    const structureRaw=s(req.structure).trim();
    if(req.propertyType==='residential'){
      if(structureRaw)throw new ApiError(400,'Structure is only valid for commercial or industrial enquiries');
      const tokens=bhkRaw?bhkRaw.split(',').map(v=>v.trim()).filter(Boolean):[];
      if(tokens.some(v=>!validBhk(v)))throw new ApiError(400,'Choose valid BHK options');
      req.bhk=tokens.length?serializeBhkSelections(parseBhkSelections(tokens)):'';
      delete req.structure;
    }else if(req.propertyType==='commercial'||req.propertyType==='industrial'){
      if(bhkRaw)throw new ApiError(400,'BHK is only valid for residential enquiries');
      const allowedStructures=PROPERTY_STRUCTURES[req.propertyType as 'commercial'|'industrial'];
      const tokens=structureRaw?structureRaw.split(',').map(v=>v.trim()).filter(Boolean):[];
      const resolved=tokens.map(token=>allowedStructures.find(option=>option.toLowerCase()===token.toLowerCase())||'');
      if(resolved.some(v=>!v))throw new ApiError(400,'Choose valid property structure options');
      req.structure=tokens.length?allowedStructures.filter(option=>resolved.includes(option)).join(','):'';
      delete req.bhk;
    }
    if(req.requestVisit&&(!/^\d{4}-\d{2}-\d{2}$/.test(s(req.visitDate))||!parseRFC3339(`${s(req.visitDate)}T00:00:00Z`)||s(req.visitDate)<indiaCalendarDate()||! /^(?:0[1-9]|1[0-2]):[0-5]\d (?:AM|PM)$/.test(s(req.visitTime))))throw new ApiError(400,'Valid future preferred date and time are required');
    if(req.requestVisit){
      const [clock,period]=s(req.visitTime).split(' '),[hour,minute]=clock.split(':').map(Number);
      const callback=indiaLocalDateTime(s(req.visitDate),`${String(hour%12+(period==='PM'?12:0)).padStart(2,'0')}:${String(minute).padStart(2,'0')}`);
      if(!callback||callback.getTime()<=Date.now())throw new ApiError(400,'Choose a future callback date and time in India');
    }
  }
  for(const key of ['ownerId','ownerName','ownerEmail','ownerPhone','ownerRole','tenantName','tenantEmail','tenantPhone','buyers','adminRemarks'])req[key]='';
  req.isRead=false;req.priority='medium';req.timestamp=new Date().toISOString();
  if(req.propertyId) {
    const property=await bestEffort(()=>getProperty(s(req.propertyId)));
    if(property) {
      publicEnquiryTitle=publicPropertyTitle(property);publicEnquiryAddress=formatPublicPropertyLocation(property);publicEnquiryProperty=property;
      if(property.title)req.propertyTitle=property.title;
      req.propertyAddress=formatPropertyAddress(property);
      if(property.listingType)req.propertyListingType=property.listingType;
      for(const [target,source] of [['ownerName','ownerName'],['ownerEmail','ownerEmail'],['ownerId','ownerUID']])if(property[source])req[target]=property[source];
      if(!req.ownerPhone&&property.ownerUID) {
        const owner=await bestEffort(()=>getUser(s(property.ownerUID)));
        if(owner){req.ownerPhone=owner.phoneNumber;if(!req.ownerEmail)req.ownerEmail=owner.email;if(!req.ownerName)req.ownerName=owner.name;}
      }
    }
  }
  if(req.userId&&!req.userPhone) {const user=await bestEffort(()=>getUser(s(req.userId)));if(user){req.userPhone=user.phoneNumber;if(!req.userEmail)req.userEmail=user.email;if(!req.userName)req.userName=user.name;}}
  let notification:RecordData,duplicate=false;
  if(req.type==='general_inquiry') {
    // General enquiries cannot smuggle private file/property references.
    req.propertyId='';req.serviceImage='';req.adminImage='';
    const now=new Date();
    const data=model('AdminNotification',{...req,id:randomUUID(),timestamp:now,createdAt:now,updatedAt:now});
    const event=inquiryMailEvent(data),saved=await persistInquiry(request,storeModel('AdminNotification',data),Date.now(),[event]);notification=model('AdminNotification',saved.notification);duplicate=saved.duplicate;if(!duplicate)dispatchEmailOutbox([event]);
  }else if(req.type==='property_enquiry'){
    const now=new Date(),data=model('AdminNotification',{...req,id:randomUUID(),timestamp:now,createdAt:now,updatedAt:now});
    const stored=storeModel('AdminNotification',data),content=brandedEmail('New property enquiry',`<p>A customer submitted an enquiry for <strong>${escapeHtml(s(data.propertyTitle)||'a property')}</strong>.</p><p>Name: ${escapeHtml(s(data.userName))}<br>Email: ${escapeHtml(s(data.userEmail))}<br>Contact: ${escapeHtml(s(data.userPhone)||'Not provided')}</p>`,`New property enquiry for ${s(data.propertyTitle)||'a property'}. Customer: ${s(data.userName)}. Email: ${s(data.userEmail)}. Contact: ${s(data.userPhone)||'Not provided'}.`,{label:'Review enquiry',path:'/admin?tab=enquiries&enquiry='+s(data.id)});
    const event:TransactionalEmailEvent={eventType:'enquiry.property_created',eventId:`${s(data.id)}:created`,recipientRole:'admin',recipientEmail:process.env.ADMIN_EMAIL,propertyId:s(data.propertyId),recordId:s(data.id),templateId:'property-enquiry',templateVersion:1,subject:`New property enquiry | ${s(data.propertyTitle)||'Property'}`,...content,idempotencyKey:`enquiry:property:${s(data.id)}:admin`};
    const saved=await persistInquiry(request,stored,Date.now(),[event]);notification=model('AdminNotification',saved.notification);duplicate=saved.duplicate;if(!duplicate)dispatchEmailOutbox([event]);
  }else {
    for(const field of ['serviceImage','adminImage'])if(req[field])req[field]=await prepareFile(s(req[field]),actor!,s(req.propertyId),field);
    notification=await createNotification(req,actor);
  }
  const visible=wireModel('AdminNotification',notification);
  // Enquiry submission grants no additional property-location access. Keep the
  // authoritative full address in the admin record/email, never in its receipt.
  if(req.type==='property_enquiry'){visible.propertyAddress=publicEnquiryAddress;visible.propertyTitle=publicEnquiryTitle;for(const key of ['title','message','description','adminRemarks'])if(key in visible)visible[key]=publicPropertyText(visible[key],publicEnquiryProperty,'notice');}
  for(const key of ['ownerEmail','ownerPhone','tenantEmail','tenantPhone','buyers'])visible[key]='';
  return jsonResponse({success:true,message:duplicate?'Enquiry already received':'Admin notification created successfully',duplicate,notification:visible,...(req.type==='property_enquiry'?{emailNotification:{queued:!duplicate,status:duplicate?'existing':'pending'}}:{})},duplicate?200:201);
}
function paymentNoticeDestination(data:RecordData,property:RecordData|null,propertyId:string|null,uid:string){
 if(!propertyId||!property||data.propertyId!==propertyId||data.type!=='rent_payment'||data.propertyActivity!==true||!Array.isArray(data.participantUIDs)||!data.participantUIDs.includes(uid)||!Array.isArray(property.rentPaymentClaims))return '';
 const match=/^([a-f0-9]{64}):(submit|approve|reject)$/.exec(typeof data.relatedId==='string'?data.relatedId:'');if(!match)return '';
 if(data.eventType!==(match[2]==='submit'?'tenancy.rent_payment_requested':'tenancy.rent_payment_reviewed'))return '';
 const claim=property.rentPaymentClaims.find((c:RecordData)=>c.id===match[1]&&c.propertyId===propertyId);
 if(!claim||typeof claim.tenancyId!=='string'||!claim.tenancyId||claim.tenancyId.includes('/'))return '';
 if(match[2]==='submit'?(claim.ownerUID!==uid||property.ownerUID!==uid):claim.tenantUID!==uid)return '';
 return `/property/${encodeURIComponent(propertyId)}/payments?tenancyId=${encodeURIComponent(claim.tenancyId)}`;
}
export async function listNotifications(request:Request) {
  const user=await identity(request);const params=new URL(request.url).searchParams;const propertyId=params.get('propertyId');
  let query=collection() as FirebaseFirestore.Query;
  const scopedProperty=propertyId?await propertyMember(user,propertyId):null;
  if(propertyId) {if(!scopedProperty)return plainError('Property not found',404);query=query.where('propertyId','==',propertyId);}
  else {requireAdmin(user);query=query.orderBy('timestamp','desc');}
  const snapshot=await query.limit(100).get();let notifications:RecordData[]=[];
  for(const doc of snapshot.docs)try{const data=doc.data();if(user.role==='admin'&&data.participantReminder===true)continue;if(user.role!=='admin'&&data.lifecycle===true&&!(data.propertyActivity===true&&(data.userId===user.uid||Array.isArray(data.participantUIDs)&&data.participantUIDs.includes(user.uid))))continue;const personalRead=Array.isArray(data.readByUIDs)&&data.readByUIDs.includes(user.uid);if(user.role==='admin'&&(params.get('unread')==='true'&&personalRead||params.get('unread')==='false'&&!personalRead))continue;notifications.push({...model('AdminNotification',data),...(data.propertyActivity?{propertyActivity:true,status:typeof data.status==='string'?data.status:'',participantUIDs:data.participantUIDs||[]}:{}),...(paymentNoticeDestination(data,scopedProperty,propertyId,user.uid)?{destination:paymentNoticeDestination(data,scopedProperty,propertyId,user.uid)}:{}),...(propertyId&&data.propertyId===propertyId&&data.type==='rent_reminder'&&data.participantReminder===true&&data.userId===user.uid&&typeof data.tenantId==='string'&&data.tenantId&&!data.tenantId.includes('/')?{destination:`/manage-property?paymentHistory=${encodeURIComponent(propertyId)}&tenancyId=${encodeURIComponent(data.tenantId)}`}:{ }),isRead:user.role==='admin'?personalRead:data.isRead,id:doc.id,...(typeof data.relatedId==='string'?{relatedId:data.relatedId}:{})});}catch{/* Skip malformed legacy records. */}
  if(propertyId&&user.role!=='admin') {const property=await getProperty(propertyId);if(authorizedOwnerUID(property||{})!==user.uid)notifications=notifications.filter(n=>n.userId===user.uid||n.propertyActivity===true&&Array.isArray(n.participantUIDs)&&n.participantUIDs.includes(user.uid)||['agreement_termination','agreement_renewal'].includes(s(n.type)));}
  notifications.sort((a,b)=>epoch(b.timestamp)-epoch(a.timestamp));return jsonResponse(notifications.map(n=>{const visible={...wireModel('AdminNotification',n),...(n.relatedId?{relatedId:n.relatedId}:{}),...(n.propertyActivity?{status:n.status}: {}),...(n.destination?{destination:n.destination}:{})};if(user.role!=='admin'&&n.propertyActivity===true){for(const key of ['tenantPart','ownerPart','reviewerType','tenantName','tenantEmail','tenantPhone','ownerPhone','ownerEmail','userEmail','userPhone'])delete visible[key];}if(user.role!=='admin'&&n.type==='agreement_termination')Object.assign(visible,{message:'Agreement termination activity was updated.',ownerEmail:'',ownerPhone:'',tenantEmail:'',tenantPhone:'',userEmail:'',userPhone:''});return visible;}));
}
export async function readNotification(request:Request,id:string) {
  const actor=await identity(request);requireAdmin(actor);let archive=true;
  if(Number(request.headers.get('Content-Length'))>0)try{const req=knownFields(await readObject(request),['action']);if(req.action==='unarchive')archive=false;}catch{/* Go ignores malformed optional bodies. */}
  const now=new Date();const action=archive?'archived':'unarchived';
  await getDatabase().runTransaction(async tx=>{const ref=collection().doc(id),doc=await tx.get(ref);if(!doc.exists)throw new ApiError(404,'Notification not found');const read=Array.isArray(doc.data()?.readByUIDs)?doc.data()!.readByUIDs:[];tx.update(ref,{readByUIDs:archive?Array.from(new Set([...read,actor.uid])):read.filter((uid:string)=>uid!==actor.uid),archiveHistory:FieldValue.arrayUnion({action,timestamp:now,actorUID:actor.uid}),updatedAt:now});});
  invalidateAdminUnreadCount(actor.uid);
  return jsonResponse({message:`Notification ${action}`,id,action});
}
export async function remarksNotification(request:Request,id:string) {
  const actor=await identity(request);requireAdmin(actor);let req:RecordData;
  try{req=knownFields(await readObject(request),['remarks','adminImage']);for(const key of ['remarks','adminImage'])if(req[key]!=null&&typeof req[key]!=='string')throw new Error('Invalid string');}catch{return plainError('Invalid request body',400);}
  const remarks=s(req.remarks);let adminImage=s(req.adminImage);
  const before=await collection().doc(id).get();if(!before.exists)throw new ApiError(404,'Notification not found');
  restoreFileReferences(COLLECTIONS.adminNotifications,id,req,before.data()!);
  if(adminImage)adminImage=await prepareFile(s(req.adminImage),actor,s(before.data()?.propertyId),'response',s(before.data()?.adminImage));
  const intentIds:string[]=[];await saveMediaRecord(COLLECTIONS.adminNotifications,id,{...before.data(),adminRemarks:remarks,updatedAt:new Date(),...(adminImage?{adminImage}:{})},actor,false,async tx=>{const intent=await stageUserEvent(tx,{eventType:'request.admin_response',eventId:`${id}:${String(before.data()?.updatedAt||'response')}:${remarks}`,recipients:[{uid:s(before.data()?.userId),role:'requester'}],propertyId:s(before.data()?.propertyId),recordId:id,templateId:'admin-response',subject:'Request response from PropBank',title:'PropBank request update',bodyHtml:`<p>${escapeHtml(remarks)}</p>`,bodyText:remarks,action:{label:'View your property',path:before.data()?.propertyId?`/manage-property/${s(before.data()?.propertyId)}`:'/manage-property'}});intentIds.push(intent.id);return intent.write;});

  dispatchNotificationIntents(intentIds);
  return jsonResponse({success:true,message:'Admin remarks updated successfully',id,remarks,adminImage});
}
export async function deleteNotification(request:Request,id:string) {
  requireAdmin(await identity(request));await collection().doc(id).delete();invalidateAdminUnreadCount();return jsonResponse({message:'Notification deleted successfully',id});
}
