import {publicPropertyText} from '@/lib/public-unit-privacy';
import {publicPropertyLocation,publicPropertyTitle} from '@/lib/public-property-location';
import {propertyEmailContext} from '@/lib/email-design';
import {listingApproved} from '../../listing-policy';
import 'server-only';
import { randomInt, randomUUID, createHash } from 'node:crypto';
import { getDatabase, COLLECTIONS } from '../firestore';
import { requireAdmin, requireSelfOrAdmin } from '../permissions';
import {AccessError} from '../auth';
import { ApiError, jsonResponse, plainError } from '../http';
import { model, storeModel, wireModel, wireValue, stringValue as s, type RecordData } from './contracts';
import { identity, readModel, readObject, getRecord, epoch, parseRFC3339, firestoreTime, goTimeString } from './domain-contracts';
import { bestEffort, escapeHtml } from './property-effects';
import { getUser } from './users';
import { getProperty } from './properties';
import { createNotification } from './notifications';
import {stageUserEvent,dispatchNotificationIntents} from './transactional-email';
import {formatIST} from './group2-mail';
import {publicProject} from './public-projects';
const wireVisit=(visit:RecordData)=>({...wireModel('Visit',visit),managementVersion:Number(visit.managementVersion||0)});
const response=(success:boolean,message:string,visit?:RecordData|null,visits?:RecordData[])=>jsonResponse({success,message,...(visit?{visit:wireVisit(visit)}:{}),...(visits?{visits:visits.map(wireVisit)}:{})});
const collection=()=>getDatabase().collection(COLLECTIONS.visits);
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function requireVisitAdminEmail() {
  const email=s(process.env.ADMIN_EMAIL).trim().toLowerCase();
  if(!emailPattern.test(email))throw new ApiError(503,'Visit notifications are unavailable because ADMIN_EMAIL is missing or invalid');
  return email;
}
async function visitID() {
  for(let attempt=0;attempt<10;attempt++) {
    const id=Array.from({length:4},()=>String.fromCharCode(65+randomInt(26))).join('')+Array.from({length:4},()=>String(randomInt(10))).join('');
    if(!(await collection().doc(id).get()).exists)return id;
  }
  return `VISIT${randomUUID()}`;
}
function validateVisit(req:RecordData) {
  if(req.title!==undefined&&(!s(req.title).trim()||s(req.title).trim().length>120))throw new ApiError(400,'Visit title must be 1–120 characters');
  if(req.description!==undefined&&s(req.description).length>1000)throw new ApiError(400,'Visit details must be 1000 characters or fewer');
  if(req.status&&!['scheduled','completed','cancelled'].includes(s(req.status)))throw new ApiError(400,'Invalid visit status');
  if(req.reminderType==='mobile')throw new ApiError(400,'Mobile notification delivery is not configured; choose email or none');
  if(req.reminderType&&!['email','none'].includes(s(req.reminderType)))throw new ApiError(400,'Invalid reminder type');
  if(req.reminderTime!==undefined&&(typeof req.reminderTime!=='number'||!Number.isInteger(req.reminderTime)||req.reminderTime<0||req.reminderTime>10080))throw new ApiError(400,'Reminder time must be 0–10080 minutes');
  if(req.visitDate&&!parseRFC3339(req.visitDate))throw new ApiError(400,'Invalid visit date');
}
async function stageVisit(tx:FirebaseFirestore.Transaction,visit:RecordData,actorUID:string){
 if(visit.projectVisit===true){const intent=await stageUserEvent(tx,{actorUID,eventType:`visit.${s(visit.status)||'scheduled'}`,eventId:`project-visit:${s(visit.id)}:${Number(visit.managementVersion||0)}`,recipients:[{role:'admin',email:process.env.ADMIN_EMAIL}],recordId:s(visit.id),templateId:'project-visit-admin',subject:'Project visit updated',title:'Project visit updated',bodyHtml:`<p>${escapeHtml(s(visit.title))}</p>`,bodyText:s(visit.title),action:{label:'Open admin visits',path:'/admin?tab=visits'}});return {ids:[intent.id],write:intent.write};}
 const db=getDatabase(),uid=s(visit.userId),adminEmail=s(process.env.ADMIN_EMAIL).trim().toLowerCase(),p=visit.propertyId?await tx.get(db.collection(COLLECTIONS.properties).doc(s(visit.propertyId))):null,property=p?.exists?{...p.data(),id:p.id} as RecordData:null,requester=(await tx.get(db.collection(COLLECTIONS.users).doc(uid))).data(),owner=property?.ownerUID?(await tx.get(db.collection(COLLECTIONS.users).doc(s(property.ownerUID)))).data():null;
 const scheduledAt=epoch(visit.visitDate),status=s(visit.status)||'scheduled',version=Number(visit.managementVersion||0),visitTitle=s(visit.title),propertyTitle=s(property?.title)||'General property visit',when=formatIST(new Date(scheduledAt)),details=s(visit.description),eventId=`${s(visit.id)}:${version}:${status}`;
 const commonHtml=`<p><strong>${escapeHtml(visitTitle)}</strong><br>${escapeHtml(propertyTitle)}</p><p>Status: ${escapeHtml(status.replaceAll('_',' '))}<br>Scheduled: ${escapeHtml(when)}</p>${details?`<p>${escapeHtml(details)}</p>`:''}`,commonText=`${visitTitle}. ${propertyTitle}. Status: ${status.replaceAll('_',' ')}. Scheduled: ${when}.${details?` Details: ${details}`:''}`;
 const adminHtml=`<p>Requester: ${escapeHtml(s(requester?.name)||'Registered user')}<br>Verified email: ${escapeHtml(s(requester?.email))}</p>${commonHtml}`;
 const requesterVisit=publicPropertyText(visitTitle,property||{},'notice'),requesterDetails=publicPropertyText(details,property||{},'notice');
 const requesterProperty=property?{...publicPropertyLocation(property),title:publicPropertyTitle(property)}:{};
 const requesterHtml=`<p>${escapeHtml(publicPropertyTitle(property||{}))}</p><p>Status: ${escapeHtml(status.replaceAll('_',' '))}<br>Scheduled: ${escapeHtml(when)}</p>`;
 const staged=[await stageUserEvent(tx,{actorUID,emailContext:propertyEmailContext(requesterProperty,[{label:'Visit',value:requesterVisit},{label:'Scheduled',value:when},{label:'Details',value:requesterDetails}],{status}),eventType:`visit.${status}`,eventId:`${eventId}:requester`,recipients:[{uid,role:'requester',name:s(requester?.name)}],propertyId:s(property?.id),recordId:s(visit.id),templateId:'visit-activity-requester',subject:'Property visit updated',title:'Property visit updated',bodyHtml:requesterHtml,bodyText:`${publicPropertyTitle(property||{})}. Status: ${status.replaceAll('_',' ')}. Scheduled: ${when}.`,action:{label:'Open Visit Planner',path:'/visit-planner'}})];
 if(emailPattern.test(adminEmail)&&s(requester?.email).toLowerCase()!==adminEmail)staged.push(await stageUserEvent(tx,{actorUID,emailContext:propertyEmailContext(property||{},[{label:'Visit',value:visitTitle},{label:'Scheduled',value:when},{label:'Details',value:details}],{status}),eventType:`visit.${status}`,eventId:`${eventId}:admin`,recipients:[{role:'admin',email:adminEmail}],propertyId:s(property?.id),recordId:s(visit.id),templateId:'visit-activity-admin',subject:'PropBank visit activity',title:'Visit activity requires attention',bodyHtml:adminHtml,bodyText:`Requester: ${s(requester?.name)||'Registered user'} (${s(requester?.email)}). ${commonText}`,action:{label:'Open admin visits',path:'/admin?tab=visits'}}));
 if(property?.ownerUID&&s(property.ownerUID)!==uid&&owner?.isActive!==false&&owner?.emailVerified!==false)staged.push(await stageUserEvent(tx,{actorUID,emailContext:propertyEmailContext(property||{},[{label:'Visit',value:visitTitle},{label:'Scheduled',value:when},{label:'Details',value:details}],{status}),eventType:`visit.${status}`,eventId:`${eventId}:owner`,recipients:[{uid:s(property.ownerUID),role:'owner',name:s(owner?.name)}],propertyId:s(property.id),recordId:s(visit.id),templateId:'visit-activity-owner',subject:'Property visit updated',title:'Visit scheduled for your property',bodyHtml:`<p><strong>${escapeHtml(propertyTitle)}</strong></p><p>Visitor: ${escapeHtml(s(requester?.name)||'Registered PropBank user')}<br>Status: ${escapeHtml(status.replaceAll('_',' '))}<br>Scheduled: ${escapeHtml(when)}</p>`,bodyText:`${propertyTitle}. Visitor: ${s(requester?.name)||'Registered PropBank user'}. Status: ${status.replaceAll('_',' ')}. Scheduled: ${when}.`,action:{label:'View property',path:`/manage-property/${s(property.id)}`}}));
 return {ids:staged.map(i=>i.id),write:()=>staged.forEach(i=>i.write())};
}
/** Admin schedules a guest request explicitly; no guest is impersonated. */
export async function scheduleProjectVisit(request:Request){
 const user=await identity(request);requireAdmin(user);const body=await readObject(request,8192);
 if(Object.keys(body).some(k=>!['enquiryId','visitDate'].includes(k))||typeof body.enquiryId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(body.enquiryId)||typeof body.visitDate!=='string')throw new ApiError(400,'Check the request and visit date');
 const date=parseRFC3339(body.visitDate);if(!date||date.getTime()<=Date.now())throw new ApiError(400,'Choose a future visit date');
 const db=getDatabase(),enquiryId=body.enquiryId,id='project-'+createHash('sha256').update(enquiryId).digest('hex').slice(0,32),visitRef=collection().doc(id);
 await db.runTransaction(async tx=>{const [actor,enquiry,existing]=await Promise.all([tx.get(db.collection(COLLECTIONS.users).doc(user.uid)),tx.get(db.collection(COLLECTIONS.adminNotifications).doc(enquiryId)),tx.get(visitRef)]);
  if(!actor.exists||actor.data()?.role!=='admin'||actor.data()?.isActive===false)throw new AccessError(403,'Active administrator required');
  const record=enquiry.data();if(!record||record.type!=='property_enquiry'||record.source!=='project_enquiry'||record.inquiryType!=='visit')throw new ApiError(404,'Project visit request not found');
  if(existing.exists)throw new ApiError(409,'A visit has already been scheduled for this request');
  const projectId=s(record.projectId);if(!/^[A-Za-z0-9_-]{1,100}$/.test(projectId))throw new ApiError(409,'Project reference requires review');
  const projectDoc=await tx.get(db.collection('new_projects').doc(projectId)),project=projectDoc.exists?publicProject(projectId,projectDoc.data()||{}):null;if(!project)throw new ApiError(409,'Project is no longer available for scheduling');
  const configurationId=s(record.configurationId),configuration=configurationId?project.configurations.find(c=>c.id===configurationId):undefined;if(configurationId&&!configuration)throw new ApiError(409,'The selected configuration is no longer available');
  const now=new Date(),base=model('Visit',{id,title:`Project visit: ${project.name}`,description:configuration?`Configuration: ${configuration.unitType}`:'Project visit',userId:'',propertyId:'',visitDate:goTimeString(body.visitDate),status:'scheduled',isCompleted:false,reminderType:'none',reminderTime:0,createdAt:now,updatedAt:now});
  tx.create(visitRef,{...storeModel('Visit',base),visitDate:firestoreTime(body.visitDate),managementVersion:0,projectVisit:true,projectId,projectTitle:project.name,configurationId,configurationName:configuration?.unitType||'',enquiryId,requesterName:s(record.userName),requesterPhone:s(record.userPhone),requesterEmail:s(record.userEmail),createdByUID:user.uid});
 });return jsonResponse({success:true,id},201);
}
export async function createVisit(request:Request) {
  const user=await identity(request);
  const adminEmail=requireVisitAdminEmail();
  let req:RecordData;try{req=await readModel(request,'CreateVisitRequest');}catch{return jsonResponse({success:false,message:'Invalid request body'},400);}
  if(!req.title||!req.visitDate)return jsonResponse({success:false,message:'Missing required fields: title, visitDate'},400);
  const date=parseRFC3339(req.visitDate);if(!date)return jsonResponse({success:false,message:'Invalid date format. Use ISO 8601 format'},400);
  if(date.getTime()<=Date.now())return jsonResponse({success:false,message:'Visit date must be in the future'},400);
  req.reminderType='email';req.reminderTime=30;validateVisit(req);
  if(req.propertyId) {const property=await getProperty(s(req.propertyId));if(!property||property.isActive!==true||property.status==='inactive'||!listingApproved(property)||property.createdAs==='tenant'||property.listingType==='manage'||property.isSold||property.isRented||property.rentalStatus==='rented')throw new ApiError(404,'Available property not found');}
  const now=new Date();const visit:RecordData={...model('Visit',{...req,id:await visitID(),userId:user.uid,visitDate:goTimeString(req.visitDate),status:'scheduled',isCompleted:false,createdAt:now,updatedAt:now}),managementVersion:0};
  const intentIds:string[]=[];await getDatabase().runTransaction(async tx=>{const intent=await stageVisit(tx,visit,user.uid);intentIds.push(...intent.ids);intent.write();tx.create(collection().doc(s(visit.id)),{...storeModel('Visit',visit),visitDate:firestoreTime(req.visitDate),managementVersion:0});});
  console.info('visit_email_stage',{stage:'visit_saved',visitId:s(visit.id)});
  dispatchNotificationIntents(intentIds);
  return jsonResponse({success:true,message:'Visit scheduled successfully',visit:wireVisit(visit)},201);
}
export async function listVisits(request:Request) {
  const params=new URL(request.url).searchParams;const uid=params.get('userId');
  if(!uid)return plainError('User ID required for visits',400);
  const user=await identity(request);requireSelfOrAdmin(user,uid);
  const status=params.get('status');
  if(status&&!['active','completed','cancelled'].includes(status))throw new ApiError(400,'Invalid visit status filter');
  // A requester-scoped equality query needs no composite index. Sorting after the
  // bounded user query avoids production failures when userId+visitDate is absent.
  const snapshot=await collection().where('userId','==',uid).get();let visits:RecordData[]=[];
  for(const doc of snapshot.docs){try{const raw=doc.data(),visit=model('Visit',raw);visit.id=doc.id;visit.managementVersion=Number(raw.managementVersion||0);visits.push(visit);}catch{/* Preserve Go behavior: skip malformed records. */}}
  if(status==='active'||status==='completed') {
    // Passing the scheduled time is not evidence that a visit took place.
    visits=visits.filter(v=>status==='active'?!v.isCompleted&&(!v.status||v.status==='scheduled'):v.status!=='cancelled'&&(!!v.isCompleted||v.status==='completed'));
    visits.sort((a,b)=>(epoch(a.visitDate)-epoch(b.visitDate))*(status==='completed'?-1:1));
  } else if(status==='cancelled')visits=visits.filter(v=>v.status==='cancelled');
  visits.sort((a,b)=>(epoch(a.visitDate)-epoch(b.visitDate))*(status==='completed'?-1:1));
  return response(true,'Visits retrieved successfully',null,visits);
}
export async function getVisit(request:Request,id:string) {
  const user=await identity(request);const document=await collection().doc(id).get();
  if(!document.exists)return jsonResponse({success:false,message:'Visit not found'},404);
  const raw=document.data()!,visit=model('Visit',raw);visit.id=id;visit.managementVersion=Number(raw.managementVersion||0);
  requireSelfOrAdmin(user,s(visit.userId));return response(true,'Visit retrieved successfully',visit);
}
function updateFields(req:RecordData) {
  const updates:RecordData={updatedAt:new Date()};
  if('isCompleted' in req)updates.isCompleted=req.isCompleted;
  if('description' in req)updates.description=req.description;
  for(const key of ['title','reminderType','status'])if(req[key])updates[key]=req[key];
  const date=firestoreTime(req.visitDate);if(date)Object.assign(updates,{visitDate:date,notifiedAt:null,reminderDelivery:null});
  if(typeof req.reminderTime==='number')updates.reminderTime=req.reminderTime;
  if(req.status==='completed'||req.isCompleted===true)Object.assign(updates,{status:'completed',isCompleted:true});
  else if(req.status==='scheduled'||req.status==='cancelled')updates.isCompleted=false;
  return updates;
}
export async function updateVisit(request:Request,id:string) {
  const user=await identity(request),adminEmail=s(process.env.ADMIN_EMAIL).trim().toLowerCase();let req:RecordData;
  try{req=await readObject(request);model('UpdateVisitRequest',req,true);}catch{return jsonResponse({success:false,message:'Invalid request body'},400);}
  if(Object.keys(req).some(key=>!['title','description','visitDate','status','isCompleted','expectedVersion'].includes(key)))throw new ApiError(400,'Unsupported visit field');
  if(req.visitDate){req.reminderType='email';req.reminderTime=30;}
  validateVisit(req);
  if(req.visitDate&&parseRFC3339(req.visitDate)!.getTime()<=Date.now())throw new ApiError(400,'Visit date must be in the future');
  if('expectedVersion' in req&&(!Number.isInteger(req.expectedVersion)||Number(req.expectedVersion)<0))throw new ApiError(400,'Invalid visit version');
  const db=getDatabase(),ref=collection().doc(id),intentIds:string[]=[];
  await db.runTransaction(async tx=>{
    const doc=await tx.get(ref);if(!doc.exists)throw new ApiError(404,'Visit not found');const before=doc.data()!;
    const actor=await tx.get(db.collection(COLLECTIONS.users).doc(user.uid));
    if(!actor.exists||actor.data()?.isActive===false)throw new AccessError(403,'Active user required');
    if(actor.data()?.role!=='admin'&&user.uid!==before.userId)throw new AccessError(403,'Access denied');
    if(req.expectedVersion!==undefined&&req.expectedVersion!==Number(before.managementVersion||0))throw new ApiError(409,'Visit changed; refresh and retry');
    const previousStatus=visitStatus(before);
    // Check the transaction snapshot, including legacy completion flags, before any write.
    if(previousStatus==='completed'||previousStatus==='cancelled')throw new ApiError(409,`This ${previousStatus} visit can no longer be modified`);
    if('isCompleted' in req&&req.status&&req.isCompleted!==(req.status==='completed'))throw new ApiError(400,'Visit completion and status disagree');
    const updates=updateFields(req);
    if(before.projectVisit===true)updates.reminderType='none';
    updates.managementVersion=Number(before.managementVersion||0)+1;
    if(actor.data()?.role==='admin') {
      const history=Array.isArray(before.visitAdminHistory)?before.visitAdminHistory:[];
      if(history.length>=200)throw new ApiError(409,'Visit administration history limit reached');
      updates.visitAdminHistory=[...history,{actorUID:user.uid,at:updates.updatedAt,previousStatus:visitStatus(before),status:visitStatus({...before,...updates}),changes:Object.fromEntries(Object.keys(req).filter(key=>key!=='expectedVersion').map(key=>[key,updates[key]??req[key]])),version:updates.managementVersion}];
    }
    const intent=await stageVisit(tx,{...before,...updates,id},user.uid);intentIds.push(...intent.ids);intent.write();tx.update(ref,updates);
  });
  const document=await ref.get();let updated:RecordData|null=null;if(document.exists){const raw=document.data()!;updated=model('Visit',raw);updated.id=id;updated.managementVersion=Number(raw.managementVersion||0);}dispatchNotificationIntents(intentIds);return response(true,'Visit updated successfully',updated);
}
export async function deleteVisit(request:Request,id:string) {
  const user=await identity(request);const visit=await getRecord(COLLECTIONS.visits,id,'Visit');if(visit)requireSelfOrAdmin(user,s(visit.userId));
  const ids:string[]=[];await getDatabase().runTransaction(async tx=>{const ref=collection().doc(id),fresh=await tx.get(ref);if(!fresh.exists)return;requireSelfOrAdmin(user,s(fresh.data()?.userId));const intent=await stageVisit(tx,{...fresh.data(),id,status:'cancelled',managementVersion:Number(fresh.data()?.managementVersion||0)+1},user.uid);ids.push(...intent.ids);intent.write();tx.delete(ref);});dispatchNotificationIntents(ids);return response(true,'Visit deleted successfully');
}

function visitStatus(visit:RecordData):string {
  return visit.status==='cancelled'?'cancelled':visit.isCompleted===true||visit.status==='completed'?'completed':s(visit.status)||'scheduled';
}
export async function listAdminVisits(request:Request) {
 const user=await identity(request);requireAdmin(user);
 const params=new URL(request.url).searchParams,status=params.get('status')||'',propertyId=params.get('propertyId')||'',from=params.get('dateFrom')||'',to=params.get('dateTo')||'';
 if(status&&!['scheduled','completed','cancelled'].includes(status)||propertyId.includes('/'))throw new ApiError(400,'Invalid visit filter');
 for(const date of [from,to])if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!parseRFC3339(date+'T00:00:00Z')))throw new ApiError(400,'Invalid visit date filter');
 if(from&&to&&from>to)throw new ApiError(400,'Visit date range is reversed');
 const snapshot=await (propertyId?collection().where('propertyId','==',propertyId):collection()).get(),visits:RecordData[]=[];
 const profiles=new Map<string,Awaited<ReturnType<typeof getUser>>>(),properties=new Map<string,Awaited<ReturnType<typeof getProperty>>>();
 for(const doc of snapshot.docs) {
  const raw=doc.data();let visit:RecordData;try{visit=model('Visit',raw);}catch{continue;}visit.id=doc.id;
  const currentStatus=visitStatus(visit),time=epoch(visit.visitDate),day=Number.isFinite(time)?new Date(time+330*60000).toISOString().slice(0,10):'';
  if(status&&status!==currentStatus||propertyId&&visit.propertyId!==propertyId||from&&(!day||day<from)||to&&(!day||day>to))continue;
  const uid=s(visit.userId),pid=s(visit.propertyId);
  if(uid&&!profiles.has(uid))profiles.set(uid,await getUser(uid));
  if(pid&&!pid.includes('/')&&!properties.has(pid))properties.set(pid,await getProperty(pid));
  const profile=profiles.get(uid),property=properties.get(pid);
  visits.push({...wireModel('Visit',visit),status:currentStatus,managementVersion:Number(raw.managementVersion||0),visitAdminHistory:wireValue(raw.visitAdminHistory||[]),requester:raw.projectVisit===true?{uid:'',name:s(raw.requesterName),email:s(raw.requesterEmail),phone:s(raw.requesterPhone)}:{uid,name:profile?.name||'',email:profile?.email||'',phone:profile?.phoneNumber||''},property:property?{id:pid,title:property.title,address:property.address||property.location}:null,...(raw.projectVisit===true?{project:{id:s(raw.projectId),title:s(raw.projectTitle),configuration:s(raw.configurationName)},enquiryId:s(raw.enquiryId)}:{})});
 }
 visits.sort((a,b)=>epoch(a.visitDate)-epoch(b.visitDate));return jsonResponse({success:true,visits});
}
