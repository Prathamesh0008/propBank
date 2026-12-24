import {redactPersonalAddresses} from '@/lib/personal-address';
import {propertyEmailContext} from '@/lib/email-design';
import {formatDisplayMonth} from '@/lib/date-format';
import {documentPage,memberPropertyPage,validId} from '../query-pages';
import {rentForBillingPeriod,localRentDate} from '@/lib/rent-resolution';
import {checkDocumentAccess,privateLeaseEvidence,canReadLeaseEvidence} from './document-access';
import 'server-only';
import {randomUUID} from 'node:crypto';
import {getDatabase,COLLECTIONS} from '../firestore';
import {requireUser,AccessError} from '../auth';
import {authorizedOwnerUID,isPropertyTenant,requireOwnerOrAdmin} from '../permissions';
import {ApiError,jsonResponse} from '../http';
import {propertyMember,readObject,epoch} from './domain-contracts';
import {propertyResponse,wireValue,isRecord} from './contracts';
import {lifecycle,tenantLifecycle,dueDate,todayIST,ledgerStatus} from '../../property-product';
import type {ProductRecord as RecordData} from '../../property-product';
import {stageUserEvent,dispatchNotificationIntents} from './transactional-email';
import {bestEffort,escapeHtml} from './property-effects';

async function relatedRecords(collection:string,propertyIds:string[]){
 const grouped=Object.assign(new Map<string,RecordData[]>(),{partial:false});for(const id of propertyIds)grouped.set(id,[]);
 for(let offset=0;offset<propertyIds.length;offset+=30){
  const ids=propertyIds.slice(offset,offset+30),snapshot=await getDatabase().collection(collection).where('propertyId','in',ids).orderBy('__name__').limit(251).get();
  if(snapshot.docs.length===251)grouped.partial=true;
  for(const doc of snapshot.docs.slice(0,250)){const value={...doc.data(),id:doc.id} as RecordData,key=String(value.propertyId||'');if(grouped.has(key))grouped.get(key)!.push(value);}
 }
 return grouped;
}
export async function propertyHub(request:Request){
 const user=await requireUser(request),params=new URL(request.url).searchParams,id=params.get('propertyId'),billingMonth=params.get('billingMonth');
 if(billingMonth&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(billingMonth))throw new ApiError(400,'Invalid billing month');
 let properties:RecordData[]=[],nextCursor:string|null=null;const activityPages:Record<string,string|null>={},collections=[COLLECTIONS.documents,COLLECTIONS.inspectionReports,COLLECTIONS.serviceRequests,COLLECTIONS.visits,COLLECTIONS.negotiations];const activityCollection=params.get('activityCollection')||'',activityCursor=params.get('activityCursor')||'';if(activityCollection&&!collections.includes(activityCollection as typeof collections[number])||activityCursor&&!validId(activityCursor))throw new ApiError(400,'Invalid activity page');
 if(id){const p=await propertyMember(user,id);if(!p)throw new ApiError(404,'Property not found');properties=[{...p,id}];}
 else if(user.role==='admin'){const page=await documentPage(getDatabase().collection(COLLECTIONS.properties),25,params.get('cursor')||'');properties=page.docs.map(d=>({...d.data(),id:d.id}));nextCursor=page.nextCursor;}
 else {const page=await memberPropertyPage(user,params.get('cursor')||'',true,25,true);properties=page.properties;nextCursor=page.nextCursor;}
 let truncated=!!nextCursor;
 const negotiationRole=params.get('negotiationRole')||'',negotiationCursor=params.get('negotiationCursor')||'',negotiationPages:Record<string,string|null>={};if(negotiationRole&&!['brokerUID','customerUID'].includes(negotiationRole)||negotiationCursor&&!validId(negotiationCursor))throw new ApiError(400,'Invalid negotiation page');
 const propertyIds=properties.map(property=>String(property.id));
 const related=id?null:await Promise.all(collections.map(collection=>relatedRecords(collection,collection===COLLECTIONS.documents?properties.filter(p=>p.listingType!=='pre_leased'||canReadLeaseEvidence(user,p)).map(p=>String(p.id)):propertyIds)));
 if(related?.some(group=>group.partial))truncated=true;
 const hubs:RecordData[]=[],actions:RecordData[]=[];const today=todayIST();
 for(const p of properties){
  const role=user.role==='admin'?'admin':authorizedOwnerUID(p)===user.uid?'owner':'tenant';
  let permittedTenants=(p.tenants||[]).filter((t:RecordData)=>role!=='tenant'||t.linkConfirmationRequired!==true&&isPropertyTenant(user,{tenants:[t]}));
  // Canonical tenancy IDs bind legacy tenant-owned ledgers to this property.
  const canonicalRead=getDatabase().collection(COLLECTIONS.tenants).where('propertyId','==',p.id).limit(101).get();
  const [boundDocuments,inspections,allRequests,allVisits,allOffers]=id?await Promise.all(collections.map(async collection=>{if(collection===COLLECTIONS.documents&&!canReadLeaseEvidence(user,p)&&p.listingType==='pre_leased'){activityPages[collection]=null;truncated=true;return [] as RecordData[];}const page=await documentPage(getDatabase().collection(collection).where('propertyId','==',p.id),50,activityCollection===collection?activityCursor:'');activityPages[collection]=collection===COLLECTIONS.documents&&!canReadLeaseEvidence(user,p)?null:page.nextCursor;if(collection===COLLECTIONS.documents&&!canReadLeaseEvidence(user,p))truncated=true;if(page.nextCursor||activityCollection===collection&&activityCursor)truncated=true;return page.docs.map(doc=>({...doc.data(),id:doc.id} as RecordData));})):related!.map(group=>group.get(String(p.id))||[]);
  const canonicalPage=await canonicalRead;
  const canonical=(canonicalPage?.docs||[]).map(doc=>({...doc.data(),id:doc.id} as RecordData));
  const canonicalActive=canonical.filter(t=>t.isActive===true);
  if(role==='tenant'){
    permittedTenants=permittedTenants.filter((t:RecordData)=>{const current=canonical.find(row=>row.id===t.id);return !current||current.isActive===true&&current.linkConfirmationRequired!==true&&current.ownerUID===p.ownerUID&&(!current.userUID||current.userUID===user.uid);});
    if(!permittedTenants.length)throw new AccessError(403,'A confirmed active tenancy is required');
  }
  const occupied=p.agreementStatus!=='terminated'&&canonicalActive.some(t=>t.ownerUID===p.ownerUID&&t.userUID&&t.linkConfirmationRequired!==true&&(p.tenants||[]).some((embedded:RecordData)=>embedded.id===t.id&&embedded.isActive===true&&embedded.userUID===t.userUID&&embedded.linkConfirmationRequired!==true));
  const occupancyStatus=occupied?'Occupied':(canonicalPage&&canonicalPage.docs.length>100)||canonicalActive.length||(p.tenants||[]).some((t:RecordData)=>t.isActive===true)?'Tenancy needs review':p.rentalStatus==='rented'?'Rented':p.rentalStatus==='available'?'Available':'Occupancy not recorded';
  if(canonicalPage&&canonicalPage.docs.length>100)truncated=true;

  const complete=(collection:string)=>collection===COLLECTIONS.documents&&!canReadLeaseEvidence(user,p)?false:id?!activityPages[collection]&&!(activityCollection===collection&&activityCursor):!related![collections.indexOf(collection as typeof collections[number])].partial;
  const documents:RecordData[]=[];for(const document of boundDocuments){try{await checkDocumentAccess(user,document,p);documents.push(document);}catch(error){if(!(error instanceof AccessError))throw error;}}
  const requests=allRequests.filter(r=>role!=='tenant'||r.userUID===user.uid);
  const visits=allVisits.filter(v=>role!=='tenant'||v.userId===user.uid);
  const offers=allOffers.filter(n=>user.role==='admin'||[n.ownerUID,n.customerUID,n.brokerUID].includes(user.uid));
  const history:RecordData[]=[];
  const event=(at:unknown,label:string,source:string,actorUID?:unknown)=>{if(epoch(at))history.push({at:wireValue(at),label,source,actorUID:actorUID||''});};
  event(p.createdAt,'Property added','Property');if(epoch(p.updatedAt)>epoch(p.createdAt))event(p.updatedAt,'Property updated (latest stored update)','Property');
  for(const t of permittedTenants){event(t.createdAt,`Tenant assigned: ${t.firstName||t.userUID||'Tenant'}`,'Tenant');if(t.isActive===false)event(t.updatedAt,'Tenant marked inactive','Tenant');}
  for(const h of p.agreementHistory||[])event(h.at,`Agreement: ${h.action}`,'Agreement',h.actorUID);
  if(p.agreementRequest)event(p.agreementRequest.requestedAt,`${p.agreementRequest.kind} requested`,'Agreement',p.agreementRequest.requestedBy);
  for(const d of documents){event(d.createdAt,`Document uploaded: ${d.documentName}`,'Documents',d.userId);for(const h of d.statusHistory||[])event(h.at,`Document ${h.status}`,'Documents',h.actorUID);}
  for(const i of inspections)event(i.createdAt,`Inspection: ${i.reportType}`,'Inspection',i.userId);
  for(const r of requests){event(r.createdAt,`Request raised: ${r.serviceName}`,'Maintenance',r.userUID);for(const h of r.history||[])event(h.at,`Request ${h.action||h.status}: ${h.status}`,'Maintenance',h.actorUID);}
  for(const v of visits){event(v.createdAt,`Visit scheduled: ${v.title}`,'Visits',v.userId);if(v.status!=='scheduled')event(v.updatedAt,`Visit ${v.status}`,'Visits',v.userId);}
  for(const n of offers)for(const h of n.history||[])event(h.at,`Negotiation: ${h.action}`,'Negotiation',h.actorUID);
  const exactTenancies=role==='tenant'?canonical.filter(t=>t.userUID===user.uid&&t.ownerUID===p.ownerUID&&t.isActive===true&&t.linkConfirmationRequired!==true&&permittedTenants.some((embedded:RecordData)=>embedded.id===t.id&&embedded.userUID===user.uid)):[];
  const tenantId=exactTenancies.length===1&&canonical.length<=100?String(exactTenancies[0].id):'';
  for(const h of p.rentLedgerHistory||[])if(role!=='tenant'||tenantId&&h.tenancyId===tenantId)event(h.at,`Rent ${h.month}: ${h.status}`,'Rent',h.actorUID);
  history.sort((a,b)=>epoch(b.at)-epoch(a.at));
  const scoped=isRecord(p.rentLedgersByTenancy)?p.rentLedgersByTenancy:{};
  const tenancyRows=(tid:string,legacy:unknown)=>{
   const explicit=isRecord(scoped[tid])?scoped[tid]:{},old=isRecord(legacy)?legacy:{};
   return Object.entries({...old,...explicit}).filter(([period,row])=>/^\d{4}-(0[1-9]|1[0-2])$/.test(period)&&isRecord(row)).map(([period,row])=>({...row as RecordData,month:period,tenancyId:tid}));
  };
  const ledger:RecordData[]=role==='tenant'?(tenantId?tenancyRows(tenantId,exactTenancies[0].rentLedger):[]):[...Object.values(p.rentLedger||{}).map((row:any)=>({...row,ledgerSource:'shared'})),...Object.keys(scoped).flatMap(tid=>tenancyRows(tid,canonical.length<=100?canonical.find(t=>t.id===tid&&t.propertyId===p.id&&t.ownerUID===p.ownerUID)?.rentLedger:undefined)),...(canonical.length<=100?canonical.filter(t=>t.propertyId===p.id&&t.ownerUID===p.ownerUID&&!(t.id in scoped)).flatMap(t=>tenancyRows(t.id,t.rentLedger)):[])];
  const selectedId=params.get('tenancyId')||'';
  const selected=role==='tenant'?exactTenancies.find(t=>t.id===tenantId):canonical.find(t=>t.id===selectedId&&t.ownerUID===p.ownerUID&&t.isActive===true);
  const rentMonth=localRentDate(p).slice(0,7),rentSuggestion=role==='tenant'&&!tenantId?{amount:null,dueDate:'',source:'unavailable'}:rentForBillingPeriod(p,billingMonth||rentMonth,selected);
  const active=p.rentalStatus==='rented'&&p.agreementStatus!=='terminated'&&p.isActive!==false&&p.status!=='inactive';
  const month=rentMonth;
  if(active&&role!=='tenant'&&canonicalActive.length<=1&&rentForBillingPeriod(p,month).amount&&!ledger.some(row=>row.month===month))ledger.push({month,expectedRent:rentForBillingPeriod(p,month).amount,dueDate:rentForBillingPeriod(p,month).dueDate,status:'due',derived:true,notes:'Scheduled terms; no payment recorded.'});
  for(const row of ledger)row.displayStatus=ledgerStatus(row,today);
  ledger.sort((a,b)=>b.month.localeCompare(a.month));
  const add=(label:string,path:string)=>actions.push({propertyId:p.id,propertyTitle:p.title,label,path,role});
  const path=`/manage-property/${p.id}`;
  if(active&&p.agreementRequest?.status==='pending'){
   const renewal=p.agreementRequest.kind==='renewal',request=p.agreementRequest;
   if(renewal){const label=request.consentStatus==='pending'?request.counterpartUID===user.uid?'Review renewal request':`Renewal request awaiting ${request.counterpartUID===p.ownerUID?'Owner':'Tenant'} approval`:request.phase==='proposal'?(role==='owner'||role==='admin'?'Review renewal agreement':'Renewal agreement awaiting final approval'):'Prepare renewal agreement';add(label,`/renew-agreement/${p.id}${request.id?'?request='+encodeURIComponent(request.id):''}`);}
   else if(role==='owner'||role==='admin')add('Termination awaiting Owner decision',`/terminate-agreement/${p.id}`);
  }
  const remaining=Math.ceil((Date.parse(String(p.agreementEndDate).slice(0,10))-Date.parse(today))/86400000);
  if(active&&remaining>=0&&remaining<=90)add(`Agreement expires in ${remaining} days`,`/renew-agreement/${p.id}`);
  if(active)for(const row of ledger)if(row.displayStatus!=='Paid'&&Number(row.expectedRent)>0&&row.dueDate<=today)add(`${row.displayStatus} rent: ${row.month} (payment not recorded)`,`${path}#overview`);
  for(const r of requests)if(!r.isArchived&&['pending','in_progress'].includes(r.status))add(`Unresolved request: ${r.serviceName}`,`${path}#maintenance`);
  for(const v of visits)if(v.status==='scheduled'&&!v.isCompleted)add(`${epoch(v.visitDate)>=Date.now()?'Upcoming visit':'Visit outcome not recorded'}: ${v.title}`,`${path}#visits`);
  for(const n of offers){const actionable=role==='owner'&&['offered','proposed'].includes(n.status)||n.customerUID===user.uid&&['owner_approved','countered'].includes(n.status)||user.role==='admin'&&['offered','accepted'].includes(n.status)||n.brokerUID===user.uid&&n.status==='offered';if(actionable)add(`Negotiation awaiting action: ${n.status}`,`${path}#negotiation`);}
  if(user.role==='admin')for(const d of documents)if(d.status==='submitted')add(`Report/document needs review: ${d.documentName}`,`/attach-documents/${p.id}`);
  const tenantProperty=role==='tenant'?{...p,tenants:permittedTenants,rentLedger:undefined,rentLedgersByTenancy:undefined,rentLedgerHistory:undefined}:p;
  const hub={documentLibraryRequired:!canReadLeaseEvidence(user,p)&&p.listingType!=='pre_leased',documentsRestricted:!canReadLeaseEvidence(user,p)&&p.listingType==='pre_leased',rentMonth,rentSuggestion,property:propertyResponse(tenantProperty,'normal',role),role,...(id?{occupancyStatus}:{}),...(role!=='tenant'?{ledgerTenancies:canonical.filter(t=>t.ownerUID===p.ownerUID&&t.isActive===true).map(t=>({id:t.id,name:[t.firstName,t.lastName].filter(Boolean).join(' ')||'Tenant'})),ledgerTenanciesIncomplete:canonical.length>100}:{}),statuses:[...lifecycle(p,requests,visits,offers),...(!collections.every(complete)?['Activity history incomplete']:[])],tenants:permittedTenants.map((t:RecordData)=>{const current=canonical.find(row=>row.id===t.id&&row.ownerUID===p.ownerUID&&row.userUID===t.userUID&&row.isActive===true&&row.linkConfirmationRequired!==true);return {...t,effectiveMonthlyRent:rentForBillingPeriod(p,rentMonth,current||t).amount,lifecycle:tenantLifecycle(t,p),linked:!!t.userUID};}),documents,inspections,requests,visits,offers,ledger,history,ledgerVersion:p.rentLedgerVersion||0,...(user.role==='admin'?{internalNotes:p.internalNotes||[]}:{}),moveIn:{tenantAssigned:(p.tenants||[]).some((t:RecordData)=>t.isActive===true),agreementRecorded:!!p.agreementStartDate&&!!p.agreementEndDate,initialInspection:inspections.some(i=>i.reportType==='on_possession')?true:complete(COLLECTIONS.inspectionReports)?false:null,documentsAttached:documents.length>0?true:complete(COLLECTIONS.documents)?false:null,activeTenancy:active},moveOut:{notice:p.agreementStatus==='notice_served'||p.agreementStatus==='terminated',finalInspection:inspections.some(i=>i.reportType==='on_handover')?true:complete(COLLECTIONS.inspectionReports)?false:null,pendingTasks:complete(COLLECTIONS.serviceRequests)?requests.filter(r=>!r.isArchived&&['pending','in_progress'].includes(r.status)).length:null,closed:p.agreementStatus==='terminated'}};
  hubs.push(role==='owner'||role==='admin'?hub:redactPersonalAddresses(hub));
 }
 if(!id&&user.role!=='admin'){
  for(const field of ['brokerUID','customerUID']){
   const page=await documentPage(getDatabase().collection(COLLECTIONS.negotiations).where(field,'==',user.uid),50,negotiationRole===field?negotiationCursor:'');const snapshot={docs:page.docs};negotiationPages[field]=page.nextCursor;if(page.nextCursor||negotiationCursor)truncated=true;
   for(const doc of snapshot.docs){const n=doc.data();if(hubs.some(h=>h.property.id===n.propertyId))continue;const actionable=field==='brokerUID'&&['offered','proposed','countered'].includes(n.status)||field==='customerUID'&&['owner_approved','countered'].includes(n.status);if(actionable)actions.push({propertyId:n.propertyId,propertyTitle:field==='customerUID'?'Property':n.propertyTitle,label:field==='brokerUID'?'Assigned negotiation awaiting broker proposal':'Owner-approved offer awaiting your acceptance',path:'/manage-property#assigned-offers',role:field==='brokerUID'?'broker':'customer'});}
  }
 }
 let pipeline:RecordData[]=[];
 if(user.role==='admin'&&!id){const inquiryPage=await getDatabase().collection(COLLECTIONS.adminNotifications).where('type','in',['general_inquiry','property_enquiry']).orderBy('__name__').limit(51).get(),inquiries=inquiryPage.docs.slice(0,50).map(d=>({...d.data(),id:d.id})) as RecordData[];if(inquiryPage.docs.length>50)truncated=true;pipeline=inquiries.filter(n=>['general_inquiry','property_enquiry'].includes(n.type)).map(n=>{const hub=hubs.find(h=>h.property.id===n.propertyId),linkedVisits=(hub?.visits||[]).filter((v:RecordData)=>n.userId&&v.userId===n.userId),linkedOffers=(hub?.offers||[]).filter((v:RecordData)=>n.userId&&v.customerUID===n.userId);const stage=linkedOffers.some((o:RecordData)=>o.status==='completed')?'Converted':linkedOffers.some((o:RecordData)=>!['withdrawn','rejected'].includes(o.status))?'Negotiation':linkedVisits.some((v:RecordData)=>v.status==='completed')?'Visited':linkedVisits.some((v:RecordData)=>v.status==='scheduled')?'Visit Scheduled':n.adminRemarks?'Admin response recorded':'New Inquiry';return {id:n.id,propertyId:n.propertyId,userId:n.userId,name:n.userName,title:n.title,stage};});}
 const metrics={totalProperties:hubs.length,ownedRelationships:hubs.filter(h=>h.property.ownerUID).length,activeTenantRelationships:hubs.reduce((n,h)=>n+h.tenants.filter((t:RecordData)=>t.isActive===true).length,0),available:hubs.filter(h=>h.statuses.includes('Available')||h.statuses.includes('Vacant')).length,rented:hubs.filter(h=>h.statuses.includes('Rented')).length,forSale:hubs.filter(h=>h.statuses.includes('For Sale')).length,pendingMaintenance:hubs.reduce((n,h)=>n+h.requests.filter((r:RecordData)=>!r.isArchived&&['pending','in_progress'].includes(r.status)).length,0),pendingApprovals:hubs.filter(h=>h.property.agreementRequest?.status==='pending').length,expiringAgreements:hubs.filter(h=>{const days=(Date.parse(String(h.property.agreementEndDate).slice(0,10))-Date.parse(today))/86400000;return h.property.rentalStatus==='rented'&&days>=0&&days<=90;}).length,openNegotiations:hubs.reduce((n,h)=>n+h.offers.filter((o:RecordData)=>!['completed','rejected','withdrawn'].includes(o.status)).length,0),upcomingVisits:hubs.reduce((n,h)=>n+h.visits.filter((v:RecordData)=>v.status==='scheduled'&&!v.isCompleted&&epoch(v.visitDate)>=Date.now()).length,0)};
 return jsonResponse({success:true,hubs:wireValue(hubs),actions,metrics,pipeline,truncated,nextCursor,activityPages,activityPageActive:!!activityCursor,negotiationPages,coverageComplete:!truncated,metricsScope:'current-property-and-activity-page'});
}

export async function updatePropertyHub(request:Request){
 const user=await requireUser(request),body=await readObject(request,16384);const id=typeof body.propertyId==='string'?body.propertyId:'';
 if(!id)throw new ApiError(400,'Property ID required');
 const db=getDatabase(),ref=db.collection(COLLECTIONS.properties).doc(id);const intentIds:string[]=[];
 await db.runTransaction(async tx=>{
  const snapshot=await tx.get(ref);if(!snapshot.exists)throw new ApiError(404,'Property not found');const p=snapshot.data()!;
  if(body.action==='internal_note'){
   if(user.role!=='admin')throw new AccessError(403,'Administrator access required');
   if(typeof body.note!=='string'||!body.note.trim()||body.note.length>2000)throw new ApiError(400,'Note must contain 1–2000 characters');
   const notes=p.internalNotes||[];if(notes.length>=200)throw new ApiError(409,'Internal note limit reached');tx.update(ref,{internalNotes:[...notes,{id:randomUUID(),text:body.note.trim(),actorUID:user.uid,at:new Date()}]});return;
  }
  if(body.action!=='rent_ledger')throw new ApiError(400,'Invalid action');
  requireOwnerOrAdmin(user,p);
  if(!Number.isInteger(body.version)||body.version!==(p.rentLedgerVersion||0))throw new ApiError(409,'Rent ledger changed; refresh before saving');
  const month=body.month,status=body.status,receiptId=body.receiptId,notes=body.notes;
  const tenancyId=typeof body.tenancyId==='string'?body.tenancyId:undefined;
  if(body.tenancyId!==undefined&&(!tenancyId||tenancyId.includes('/')||tenancyId.length>1500))throw new ApiError(400,'tenancyId: invalid tenancy reference');
  const active=await tx.get(db.collection(COLLECTIONS.tenants).where('propertyId','==',id).where('isActive','==',true).limit(2));
  if(active.docs.length>1&&!tenancyId)throw new ApiError(400,'tenancyId: select the independent tenancy for this payment');
  const tenancy=tenancyId?await tx.get(db.collection(COLLECTIONS.tenants).doc(tenancyId)):null;
  if(tenancyId&&(!tenancy?.exists||tenancy.data()?.propertyId!==id||tenancy.data()?.ownerUID!==p.ownerUID||tenancy.data()?.isActive!==true))throw new ApiError(400,'tenancyId: active tenancy does not belong to this property');
  const suggestion=rentForBillingPeriod(p,String(month||''),tenancy?.data());
  const expectedRent=body.expectedRent===undefined?Number(suggestion.amount):body.expectedRent,date=body.dueDate===undefined?suggestion.dueDate:body.dueDate;
  if(body.expectedRent===undefined&&!suggestion.amount)throw new ApiError(400,'expectedRent: no applicable rent; supply an explicit authorized amount');
  if(typeof month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)||typeof expectedRent!=='number'||!Number.isFinite(expectedRent)||expectedRent<0||expectedRent>1e9||Math.abs(expectedRent*100-Math.round(expectedRent*100))>1e-5||typeof status!=='string'||!['due','partial','paid'].includes(status)||typeof date!=='string'||!date.startsWith(month+'-')||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||typeof notes!=='string'||notes.length>1000||typeof receiptId!=='string')throw new ApiError(400,'Invalid ledger entry');
  const amountPaid=body.amountPaid===undefined?(status==='paid'?expectedRent:0):body.amountPaid;
  if(typeof amountPaid!=='number'||!Number.isFinite(amountPaid)||amountPaid<0||amountPaid>expectedRent||Math.abs(amountPaid*100-Math.round(amountPaid*100))>1e-5||status==='paid'&&amountPaid!==expectedRent||status==='partial'&&!(amountPaid>0&&amountPaid<expectedRent)||status==='due'&&amountPaid!==0)throw new ApiError(400,'amountPaid: must agree with payment status and expected rent');
  if(receiptId){const receipt=await tx.get(db.collection(COLLECTIONS.documents).doc(receiptId));if(!receipt.exists||receipt.data()?.propertyId!==id||receipt.data()?.documentType!=='payment_receipt')throw new ApiError(400,'Receipt must belong to this property');}
  const ledger=(tenancyId?p.rentLedgersByTenancy?.[tenancyId]:p.rentLedger)||{},history=p.rentLedgerHistory||[];
  if(!ledger[month]&&Object.keys(ledger).length>=120||history.length>=500)throw new ApiError(409,'Rent tracking history limit reached');
  if(ledger[month]?.status!==status||ledger[month]?.amountPaid!==amountPaid){const paidEvent={property:p,month,expectedRent,version:(p.rentLedgerVersion||0)+1};const event=paidEvent as RecordData,tenants=(Array.isArray(p.tenants)?p.tenants:[]).filter((tenant:RecordData)=>tenant.isActive===true&&tenant.linkConfirmationRequired!==true&&tenant.userUID&&(!tenancyId||tenant.id===tenancyId));const intent=await stageUserEvent(tx,{actorUID:user.uid,emailContext:propertyEmailContext(p,[{label:'Billing period',value:formatDisplayMonth(event.month)},{label:'Rent amount for this billing period',value:expectedRent,format:'money',roles:tenants.length>1?['owner','admin']:['owner','tenant','admin']},{label:'Due date',value:date,format:'date'},{label:'Recorded payment',value:amountPaid,format:'money',roles:tenants.length>1?['owner','admin']:['owner','tenant','admin']},{label:'Outstanding balance',value:expectedRent-amountPaid,format:'money',roles:tenants.length>1?['owner','admin']:['owner','tenant','admin']},{label:'Payment verification',value:'Owner-recorded payment status; not a bank settlement confirmation.'},{label:'Updated',value:new Date(),format:'datetime'}],{status}),eventType:status==='paid'?'rent.payment_recorded':'rent.payment_status_changed',eventId:`${id}:${String(event.month)}:${String(event.version)}:paid`,recipients:[{uid:String(p.ownerUID||''),role:'owner'},...tenants.map((tenant:RecordData)=>({uid:String(tenant.userUID),role:'tenant'}))],propertyId:id,recordId:`${id}:${String(event.month)}`,templateId:'rent-payment-recorded',subject:'Rent payment recorded',title:'Rent payment recorded',bodyHtml:`<p>Rent for <strong>${escapeHtml(String(p.title||'your rental property'))}</strong> payment status was updated for ${escapeHtml(formatDisplayMonth(event.month))}.</p>`,bodyText:`Rent for ${String(p.title||'your rental property')} payment status was updated for ${formatDisplayMonth(event.month)}.`,action:{label:'View rent history',path:`/manage-property/${id}#rent`}});intentIds.push(intent.id);intent.write();}
  const now=new Date();tx.update(ref,{...(tenancyId?{rentLedgersByTenancy:{...(p.rentLedgersByTenancy||{}),[tenancyId]:{...ledger,[month]:{month,expectedRent,amountPaid,outstandingBalance:expectedRent-amountPaid,dueDate:date,status,receiptId,notes,updatedAt:now,actorUID:user.uid}}}}:{rentLedger:{...ledger,[month]:{month,expectedRent,amountPaid,outstandingBalance:expectedRent-amountPaid,dueDate:date,status,receiptId,notes,updatedAt:now,actorUID:user.uid}}}),rentLedgerVersion:(p.rentLedgerVersion||0)+1,rentLedgerHistory:[...history,{month,status,...(tenancyId?{tenancyId}:{}),actorUID:user.uid,at:now,previousEntry:ledger[month]||null}]});

 });
 dispatchNotificationIntents(intentIds);
 return jsonResponse({success:true,message:'Property tracking updated'});
}
