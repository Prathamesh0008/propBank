import {randomUUID} from 'node:crypto';
import {publicListing} from '@/lib/listing-policy';
import {publicPropertyTitle,formatPublicPropertyLocation} from '@/lib/public-property-location';
import {propertyPricing} from '@/lib/property-presentation';
import {publicPropertyResponse} from './contracts';
import {indianMobile} from '@/lib/indian-phone';
import {persistInquiry} from './enquiry-protection';
import {brandedEmail,dispatchEmailOutbox,type TransactionalEmailEvent} from './transactional-email';
import 'server-only';
import {createHash} from 'node:crypto';
import {enquiryStatuses} from '../../enquiry';
import {requireUser, AccessError, type AuthenticatedUser} from '../auth';
import {getDatabase, COLLECTIONS} from '../firestore';
import {getFirebaseAdminAuth} from '../firebase-admin';
import {ApiError, jsonResponse} from '../http';
import {readObject, knownFields} from './domain-contracts';
import {stringValue as s, wireValue, type RecordData} from './contracts';
import {escapeHtml} from './property-effects';
import {stageUserEvent,dispatchNotificationIntents} from './transactional-email';

// Separate from notification payloads: owners/customers never receive internal
// tracking/history through existing notification or property endpoints.
export const ENQUIRY_ASSIGNMENTS = 'enquiry_assignments';
const notifications=()=>getDatabase().collection(COLLECTIONS.adminNotifications);
const assignments=()=>getDatabase().collection(ENQUIRY_ASSIGNMENTS);
function requireInboxRole(user:AuthenticatedUser) {
  if(!['admin','agent'].includes(user.role))throw new AccessError(403,'Administrator or assigned agent access required');
}
function project(id:string,notification:RecordData,tracking:RecordData={},delivery:RecordData={}) {
  // Explicit allowlist: no owner contacts, adminRemarks, attachments or other
  // confidential property records are granted by enquiry assignment.
  const result:RecordData={id};
  for(const key of ['title','message','propertyId','propertyTitle','propertyAddress','userName','userEmail','userPhone','source','inquiryType'])result[key]=s(notification[key]);
  return wireValue({...result,timestamp:notification.timestamp||notification.createdAt||null,isRead:notification.isRead===true,
    brokerUID:s(tracking.brokerUID),brokerName:s(tracking.brokerName),status:tracking.status||'new',
    version:tracking.version||0,history:tracking.history||[],emailDeliveryStatus:s(delivery.status)||'not_queued',emailDeliveryFailure:s(delivery.errorSummary)});
}
// Document-ID order includes historical enquiries without timestamps. Related
// records are fetched in bounded batches rather than collection scans or N+1 reads.
export async function listEnquiries(request:Request) {
  const user=await requireUser(request);requireInboxRole(user);
  const params=new URL(request.url).searchParams,cursor=params.get('cursor')||'';
  const rawLimit=params.get('limit'),limit=rawLimit===null?25:Number(rawLimit);
  if(!Number.isInteger(limit)||limit<1||limit>50||cursor.length>200||cursor.includes('/')||/[\u0000-\u001f\u007f]/.test(cursor)||cursor==='.'||cursor==='..')throw new ApiError(400,'Invalid enquiry pagination');
  const db=getDatabase();
  let query:FirebaseFirestore.Query=user.role==='admin'?notifications().where('type','==','property_enquiry'):assignments().where('brokerUID','==',user.uid);
  query=query.orderBy('__name__').limit(limit+1);
  if(cursor)query=query.startAfter(cursor);
  const snapshot=await query.get(),page=snapshot.docs.slice(0,limit),hasMore=snapshot.docs.length>limit;
  async function batch(collection:FirebaseFirestore.CollectionReference,ids:string[]) {
    const rows=new Map<string,RecordData>();
    const unique=[...new Set(ids)];
    for(let offset=0;offset<unique.length;offset+=30){
      const result=await collection.where('__name__','in',unique.slice(offset,offset+30)).get();
      for(const doc of result.docs)rows.set(doc.id,doc.data());
    }
    return rows;
  }
  const ids=page.map(doc=>doc.id);
  const related=await batch(user.role==='admin'?assignments():notifications(),ids);
  // Intake uses this stable delivery key, including retries. No outbox scan.
  const deliveryIds=ids.map(id=>createHash('sha256').update(`enquiry:property:${id}:admin`).digest('hex'));
  const deliveries=user.role==='admin'?await batch(db.collection(COLLECTIONS.emailDeliveries||'email_deliveries'),deliveryIds):new Map<string,RecordData>();
  const projectVisitIds=user.role==='admin'?page.filter(doc=>doc.data().source==='project_enquiry'&&doc.data().inquiryType==='visit').map(doc=>'project-'+createHash('sha256').update(doc.id).digest('hex').slice(0,32)):[];
  const scheduledVisits=await batch(db.collection(COLLECTIONS.visits),projectVisitIds);
  const result:RecordData[]=[];
  for(const [index,doc] of page.entries()){
    const notification=user.role==='admin'?doc.data():related.get(doc.id);
    if(notification?.type!=='property_enquiry')continue;
    const visitId='project-'+createHash('sha256').update(doc.id).digest('hex').slice(0,32),visit=scheduledVisits.get(visitId);
    result.push({...(project(doc.id,notification,user.role==='admin'?related.get(doc.id):doc.data(),deliveries.get(deliveryIds[index])) as RecordData),...(visit?.projectVisit===true&&visit.enquiryId===doc.id?{scheduledVisit:wireValue({id:visitId,status:visit.status,visitDate:visit.visitDate})}:{})} as RecordData);
  }
  return jsonResponse({success:true,enquiries:result,hasMore,nextCursor:hasMore?page.at(-1)!.id:null,order:'record_id'});
}
/** A direct link resolves one authorized record, independently of list pagination. */
export async function getEnquiry(request:Request,id:string){
  const user=await requireUser(request);requireInboxRole(user);
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(id))throw new ApiError(400,'Invalid enquiry ID');
  const db=getDatabase(),notification=await notifications().doc(id).get();
  if(!notification.exists||notification.data()?.type!=='property_enquiry')throw new ApiError(404,'Enquiry unavailable');
  const tracking=(await assignments().doc(id).get()).data()||{};
  if(user.role!=='admin'&&tracking.brokerUID!==user.uid)throw new ApiError(404,'Enquiry unavailable');
  return jsonResponse({success:true,enquiry:project(id,notification.data()!,tracking)});
}
export async function updateEnquiry(request:Request,id:string) {
  const user=await requireUser(request);requireInboxRole(user);
  if(!id||id.includes('/')||id.length>200)throw new ApiError(400,'Invalid enquiry ID');
  let req:RecordData;
  try{const raw=await readObject(request,8192),fields=['action','brokerUID','status','notes','expectedVersion'];if(Object.keys(raw).some(key=>!fields.includes(key)))throw new Error('Unsupported field');req=knownFields(raw,fields);}catch{throw new ApiError(400,'Invalid enquiry update');}
  if(!['assign','status'].includes(s(req.action))||!Number.isInteger(req.expectedVersion)||Number(req.expectedVersion)<0||('notes' in req&&typeof req.notes!=='string')||s(req.notes).length>2000)throw new ApiError(400,'Valid action, version and optional notes (up to 2000 characters) required');
  if(req.action==='assign') {
    if(user.role!=='admin')throw new AccessError(403,'Only administrators can assign enquiries');
    if(typeof req.brokerUID!=='string'||req.brokerUID.includes('/')||req.brokerUID.length>128||'status' in req)throw new ApiError(400,'Supply an agent UID or empty string to unassign');
    if(req.brokerUID) {
      try{const account=await getFirebaseAdminAuth().getUser(req.brokerUID);if(account.disabled)throw new ApiError(400,'Agent account is disabled');}
      catch(error){if(error instanceof ApiError)throw error;if((error as {code?:string}).code==='auth/user-not-found')throw new ApiError(400,'Registered agent account required');throw error;}
    }
  }else if(typeof req.status!=='string'||!Object.hasOwn(enquiryStatuses,req.status)||'brokerUID' in req)throw new ApiError(400,'Valid enquiry status required; assignment changes are admin-only');
  const db=getDatabase(),ref=assignments().doc(id);
  let result:unknown,mail:{action:string;version:number;brokerUID:string;previousBrokerUID:string;status:string;propertyId:string;propertyTitle:string}|null=null;
  const intentIds:string[]=[];
  await db.runTransaction(async tx=>{
    const notification=await tx.get(notifications().doc(id));
    if(!notification.exists||notification.data()?.type!=='property_enquiry')throw new ApiError(404,'Property enquiry not found');
    const current=await tx.get(ref),before=current.data()||{};
    const actor=await tx.get(db.collection(COLLECTIONS.users).doc(user.uid)),role=actor.data()?.role;
    if(!actor.exists||actor.data()?.isActive===false||!['admin','agent'].includes(role))throw new AccessError(403,'Active inbox role required');
    if(req.action==='assign'&&role!=='admin')throw new AccessError(403,'Only administrators can assign enquiries');
    if(role!=='admin'&&before.brokerUID!==user.uid)throw new AccessError(403,'Enquiry is not assigned to your account');
    if(req.expectedVersion!==Number(before.version||0))throw new ApiError(409,'Enquiry changed; refresh and retry');
    let brokerName=s(before.brokerName);
    if(req.action==='assign'&&req.brokerUID) {
      const target=await tx.get(db.collection(COLLECTIONS.users).doc(s(req.brokerUID)));
      if(!target.exists||target.data()?.role!=='agent'||target.data()?.isActive===false)throw new ApiError(400,'Active registered agent required');
      brokerName=s(target.data()?.name)||s(req.brokerUID);
    }
    const brokerUID=req.action==='assign'?s(req.brokerUID):s(before.brokerUID),status=req.action==='status'?s(req.status):s(before.status)||'new';
    if(req.action==='assign'&&brokerUID===s(before.brokerUID))throw new ApiError(409,'Assignment is unchanged');
    const history=Array.isArray(before.history)?before.history:[];
    if(history.length>=200)throw new ApiError(409,'Enquiry history limit reached');
    const now=new Date(),action=req.action==='status'?'status_updated':!brokerUID?'unassigned':before.brokerUID?'reassigned':'assigned';
    const tracking={notificationId:id,brokerUID,brokerName:brokerUID?brokerName:'',status,version:Number(before.version||0)+1,updatedAt:now,
      history:[...history,{action,actorUID:user.uid,at:now,notes:s(req.notes).trim(),previousBrokerUID:s(before.brokerUID),brokerUID,previousStatus:s(before.status)||'new',status}]};
    result=project(id,notification.data()!,tracking);mail={action,version:tracking.version,brokerUID,previousBrokerUID:s(before.brokerUID),status,propertyId:s(notification.data()?.propertyId),propertyTitle:s(notification.data()?.propertyTitle)||'Property enquiry'};
    if(mail){const recipients:Array<{uid?:string;role:string;email?:string}>=[];for(const uid of [mail.brokerUID,mail.previousBrokerUID])if(uid&&!recipients.some(value=>value.uid===uid))recipients.push({uid,role:'agent'});if(user.role==='admin')recipients.push({uid:user.uid,role:'admin'});else recipients.push({role:'admin',email:process.env.ADMIN_EMAIL});const label=mail.action.replaceAll('_',' ');const intent=await stageUserEvent(tx,{emailContext:{status:mail!.status,rows:[{label:'Property',value:mail!.propertyTitle},{label:'Assignment',value:label},{label:'Recorded',value:now,format:'datetime'}]},eventType:`enquiry.${mail!.action}`,eventId:`${id}:${mail!.version}:${mail!.action}`,recipients,propertyId:mail.propertyId,recordId:id,templateId:'enquiry-tracking',subject:`Enquiry ${label}`,title:'Enquiry assignment update',bodyHtml:`<p><strong>${escapeHtml(mail!.propertyTitle)}</strong></p><p>Tracking status: ${escapeHtml(mail!.status.replaceAll('_',' '))}. Assignment: ${escapeHtml(label)}.</p>`,bodyText:`${mail!.propertyTitle}. Tracking status: ${mail!.status.replaceAll('_',' ')}. Assignment: ${label}.`,action:{label:'Open enquiry inbox',path:'/admin?tab=enquiries'}});intentIds.push(intent.id);intent.write();}
    tx.set(ref,tracking);
  });
  dispatchNotificationIntents(intentIds);
  return jsonResponse({success:true,enquiry:result});
}

/** Public property intake: property and email context are server-controlled. */
export async function contactPropertyOwner(request:Request,id:string){
 if(!id||id.length>1500||id.includes('/'))throw new ApiError(404,'Property unavailable');
 const input=await readObject(request,8192);if(Object.keys(input).some(key=>!['name','phone','email','message'].includes(key)))throw new ApiError(400,'Check your enquiry details');
 const name=typeof input.name==='string'?input.name.trim():'',phone=indianMobile(input.phone),email=typeof input.email==='string'?input.email.trim().toLowerCase():'',message=typeof input.message==='string'?input.message.trim():'';
 if(!name||name.length>100||!phone||email.length>320||email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||message.length>2000)throw new ApiError(400,'Check your name, mobile number, email and message');
 const ref=getDatabase().collection(COLLECTIONS.properties).doc(id),snapshot=await ref.get(),property=snapshot.data();if(!property||!publicListing(property))throw new ApiError(404,'This property is no longer available');
 const exposed=publicPropertyResponse({...property,id}),title=publicPropertyTitle(property),location=formatPublicPropertyLocation(property),category=[exposed.propertyCategory||exposed.propertyType,exposed.configuration].filter(v=>typeof v==='string'&&v.trim()).join(' · '),price=propertyPricing(exposed),priceText=price.amount===null?'':new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(price.amount)+(price.monthly?' / month':'');
 const recordId=randomUUID(),now=new Date(),data={id:recordId,type:'property_enquiry',source:'property_details_contact_owner',title:'Property enquiry',message,propertyId:id,propertyTitle:title,propertyAddress:location,userName:name,userPhone:phone,userEmail:email,timestamp:now,createdAt:now,updatedAt:now,isRead:false,priority:'medium'};
 const escape=escapeHtml,details=[['Property',title],['Property ID',id],['Category',category],['Location',location],['Listed price',priceText],['Name',name],['Mobile',phone],['Email',email],['Message',message]].filter(([,value])=>value);
 const html=details.map(([label,value])=>`<p><strong>${escape(label)}:</strong> ${escape(value)}</p>`).join('')+`<p><a href="tel:${phone}">Call customer</a> · <a href="https://wa.me/${phone.slice(1)}">Open WhatsApp</a></p>`;
 const content=brandedEmail('New property enquiry',html,details.map(([label,value])=>`${label}: ${value}`).join('\n')+`\nCall: tel:${phone}\nWhatsApp: https://wa.me/${phone.slice(1)}`,{label:'View Property',path:`/property/${encodeURIComponent(id)}`});
 const event:TransactionalEmailEvent={eventType:'enquiry.property_created',eventId:`${recordId}:created`,recipientRole:'admin',recipientEmail:process.env.ADMIN_EMAIL,propertyId:id,recordId,templateId:'property-enquiry',templateVersion:1,subject:`New Property Enquiry — ${title}`,...content,idempotencyKey:`enquiry:property:${recordId}:admin`};
 const revision=JSON.stringify([title,location,category,priceText]);
 const saved=await persistInquiry(request,data,Date.now(),[event],async tx=>{const current=(await tx.get(ref)).data();if(!current||!publicListing(current))throw new ApiError(404,'This property is no longer available');const publicCurrent=publicPropertyResponse({...current,id}),currentPrice=propertyPricing(publicCurrent),currentText=currentPrice.amount===null?'':new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(currentPrice.amount)+(currentPrice.monthly?' / month':'');if(JSON.stringify([publicPropertyTitle(current),formatPublicPropertyLocation(current),[publicCurrent.propertyCategory||publicCurrent.propertyType,publicCurrent.configuration].filter(v=>typeof v==='string'&&v.trim()).join(' · '),currentText])!==revision)throw new ApiError(409,'Property details changed. Please refresh and try again.');});
 if(!saved.duplicate)dispatchEmailOutbox([event]);return jsonResponse({success:true,duplicate:saved.duplicate},saved.duplicate?200:201);
}
