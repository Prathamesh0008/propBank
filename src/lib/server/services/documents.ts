import {validateDocumentSharing,documentScope} from './document-access';
import {workspaceDocuments} from './document-workspace';
import {stagePropertyActivity} from './property-activity';
import {dispatchNotificationIntents} from './transactional-email';
import {PRE_LEASED_EVIDENCE,checkDocumentAccess as requireDocumentAccess,privateLeaseEvidence,canReadLeaseEvidence} from './document-access';
import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { getDatabase, COLLECTIONS } from '../firestore';
import { AccessError } from '../auth';
import { ApiError, jsonResponse, plainError } from '../http';
import { model, storeModel, wireModel, wireValue, isRecord, stringValue as s, type RecordData } from './contracts';
import { identity, propertyMember, readObject, getRecord, getRecords, epoch, parseRFC3339 } from './domain-contracts';
import { getUser } from './users';
import { getProperty } from './properties';
import { bestEffort } from './property-effects';
import {validateWorkspaceDocumentFile,prepareFile,saveMediaRecord,deleteDocumentMedia,filePropertyRelationships,cleanupMedia} from './media';
import {requirePropertyMember} from '../permissions';
import {mediaId} from '../file-projection';
const collection=()=>getDatabase().collection(COLLECTIONS.documents);
const supportingTypes=['rental_agreement','rent_receipt','property_supporting_document'];
const supportingMimeTypes=['application/pdf','image/jpeg','image/png','image/webp'];
const failure=(message:string,status:number)=>jsonResponse({success:false,message},status);
export async function createDocument(request:Request) {
  const user=await identity(request,true);let req:RecordData;let idempotencyKey='';
  try{const body=await readObject(request,20<<20);req={...model('CreateDocumentRequest',body,true)};for(const key of ['financialYear','period','amount','status','receiptDate','sharingScope','tenancyId'])if(key in body){if(typeof body[key]!=='string')throw new Error();req[key]=body[key];}if('idempotencyKey'in body){if(typeof body.idempotencyKey!=='string')throw new Error();idempotencyKey=body.idempotencyKey;}}catch{return failure('Invalid request body',400);}
  for(const [key,label]of [['propertyId','PropertyID'],['documentName','DocumentName'],['documentType','DocumentType'],['fileUrl','FileURL']])if(!req[key])return failure(`${label} is required`,400);
  if(s(req.documentName).trim().length>150||s(req.description).length>1000)return failure('Document name or description exceeds the allowed length',400);
  if(s(req.documentType).length>80||!/^[A-Za-z0-9 _-]+$/.test(s(req.documentType)))return failure('Document type is invalid',400);
  if(idempotencyKey&&!/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey))return failure('Document request key is invalid',400);
  const hasReportMetadata=['financialYear','period','amount','receiptDate'].some(key=>key in req);
  const reportType=['tds_report','payment_receipt'].includes(s(req.documentType));
  if(hasReportMetadata&&!reportType)return failure('Report metadata is not valid for this document type',400);
  if(reportType) {
    if(s(req.financialYear).length>80||s(req.period).length>80)return failure('Report metadata exceeds the allowed length',400);
    if(req.amount&&(!/^\d+(?:\.\d{1,2})?$/.test(s(req.amount))||Number(req.amount)<0))return failure('Reported amount is invalid',400);
    if(req.receiptDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(s(req.receiptDate))||!parseRFC3339(`${s(req.receiptDate)}T00:00:00Z`)))return failure('Receipt date is invalid',400);
  }
  const profile=await getUser(user.uid);if(!profile)return failure('User not found: user not found',404);
  const property=await propertyMember(user,s(req.propertyId));if(!property)return failure('Property not found: property not found',404);
  await requireDocumentAccess(user,{},property);
  if(req.status&&!['submitted','verified','rejected'].includes(s(req.status)))return failure('Invalid document status',400);
  if(user.role!=='admin'||property.listingType==='pre_leased'&&supportingTypes.includes(s(req.documentType)))req.status='submitted';
  const documentId=idempotencyKey?createHash('sha256').update(`${user.uid}:${s(req.propertyId)}:${idempotencyKey}`).digest('hex'):randomUUID();
  const prior=await collection().doc(documentId).get();
  if(prior.exists){
    const existing:RecordData={...prior.data(),id:prior.id};
    await requireDocumentAccess(user,existing,property);
    if(existing.userId!==user.uid||existing.propertyId!==req.propertyId)throw new AccessError(403,'Document request does not belong to this account');
    if(req.sharingScope&&(req.sharingScope!==existing.sharingScope||s(req.tenancyId)!==s(existing.tenancyId)))throw new ApiError(409,'This upload key was already used for different sharing settings');
    const staged=mediaId(req.fileUrl);if(staged&&req.fileUrl!==existing.fileUrl)try{await cleanupMedia(staged,user,true);}catch{/* Durable cleanup state remains available to reconciliation. */}
    return jsonResponse({success:true,message:'Document already uploaded',document:wireValue(existing)},200);
  }
  await validateDocumentSharing(user,{...req,userId:user.uid},property);
  await requireDocumentAccess(user,{...req,userId:user.uid},property);
  let url=s(req.fileUrl);
  url=await prepareFile(url,user,s(req.propertyId),s(req.documentName));
  const now=new Date();const document=model('Document',{...req,id:documentId,fileUrl:url,userId:user.uid,userName:profile.name,propertyTitle:property.title,createdAt:now,updatedAt:now});
  const asset=await getDatabase().collection('storage_objects').doc(mediaId(url)!).get();
  if(!asset.exists)return failure('Uploaded file is unavailable',400);
  const uploaded=asset.data()!;
  if(user.role!=='admin'&&uploaded.uploadedBy!==user.uid||uploaded.propertyId&&uploaded.propertyId!==req.propertyId||(Array.isArray(uploaded.bindings)&&uploaded.bindings.some((binding:RecordData)=>binding.propertyId!==req.propertyId)))throw new AccessError(403,'File does not belong to this upload and property');
  const contentType=s(asset.data()?.contentType),size=Number(asset.data()?.size||0);
  if(req.sharingScope){try{await validateWorkspaceDocumentFile({...asset.data(),id:asset.id});}catch(error){if(asset.data()?.status==='pending')try{await cleanupMedia(asset.id,user,true);}catch{}throw error;}}
  if(supportingTypes.includes(s(req.documentType))){
    if(!supportingMimeTypes.includes(contentType)||size<=0||size>5*1024*1024){const staged=mediaId(url);if(staged)try{await cleanupMedia(staged,user,true);}catch{}return failure('Supporting documents must be PDF, JPG, PNG or WebP files no larger than 5 MB',400);}
    const existing=await collection().where('propertyId','==',s(req.propertyId)).get(),supporting=existing.docs.filter(doc=>supportingTypes.includes(s(doc.data().documentType)));
    const total=supporting.reduce((sum,doc)=>sum+Number(doc.data().size||0),0)+size;
    if(supporting.length>=5||total>20*1024*1024){const staged=mediaId(url);if(staged)try{await cleanupMedia(staged,user,true);}catch{}return failure(supporting.length>=5?'A property can have up to 5 supporting documents':'Supporting documents must total 20 MB or less',400);}
  }
  const metadata:RecordData={...(req.sharingScope?{sharingScope:req.sharingScope,tenancyId:req.tenancyId||'',uploaderRole:user.role==='admin'?'Admin':user.uid===property.ownerUID?'Owner':'Tenant'}:{}),...(property.listingType==='pre_leased'?{accessScope:PRE_LEASED_EVIDENCE}:{}),contentType,size,...(idempotencyKey?{idempotencyKey}:{}),...Object.fromEntries(['financialYear','period','amount','status','receiptDate'].filter(key=>key in req).map(key=>[key,req[key]]))};
  const intentIds:string[]=[];
  await saveMediaRecord(COLLECTIONS.documents,s(document.id),{...storeModel('Document',document),...metadata},user,true,async tx=>{
    const current=await tx.get(getDatabase().collection(COLLECTIONS.properties).doc(s(req.propertyId)));if(!current.exists)throw new ApiError(404,'Property not found');
    await validateDocumentSharing(user,{...req,userId:user.uid},current.data()!,tx);
    const activity=await stagePropertyActivity(tx,user,{...current.data(),id:s(req.propertyId)},{id:s(document.id),eventType:'document.uploaded',type:'document_upload',title:reportType?'Property report uploaded':'Document uploaded',details:`${s(req.documentName)} (${s(req.documentType).replaceAll('_',' ')})`,status:s(req.status)||'submitted',document:{...document,...metadata}});intentIds.push(...activity.ids);return activity.write;
  });
  dispatchNotificationIntents(intentIds);
  return jsonResponse({success:true,message:'Document uploaded successfully',document:{...wireModel('Document',document),...metadata}},201);
}
export async function listDocuments(request:Request,propertyId:string) {
  if(!propertyId)return failure('Property ID is required',400);
  const user=await identity(request),property=await propertyMember(user,propertyId);if(!property)return failure('Property not found: property not found',404);
  await requireDocumentAccess(user,{},property);
  if(new URL(request.url).searchParams.get('workspace')==='1')return workspaceDocuments(request,user,{...property,id:propertyId});
  let documents:RecordData[];
  try{const type=new URL(request.url).searchParams.get('documentType');const base=collection().where('propertyId','==',propertyId);const snapshot=await (type?base.where('documentType','==',type):base).get();documents=snapshot.docs.map(doc=>({...doc.data(),id:doc.id}));}catch{return jsonResponse({success:false,message:'Failed to fetch documents',documents:[]},500);}
  const permitted:RecordData[]=[];for(const doc of documents){try{await requireDocumentAccess(user,doc,property);permitted.push(doc);}catch(error){if(!(error instanceof AccessError))throw error;}}documents=permitted;
  const type=new URL(request.url).searchParams.get('documentType');if(type)documents=documents.filter(d=>d.documentType===type);
  documents.sort((a,b)=>epoch(b.createdAt)-epoch(a.createdAt));return jsonResponse({success:true,documents:documents.length?documents.map(wireValue):null});
}
export async function getDocument(request:Request,id:string) {
  const user=await identity(request);const snapshot=await collection().doc(id).get();const document:RecordData|null=snapshot.exists?{...snapshot.data(),id}:null;if(!document)return plainError('Document not found',404);
  const boundProperty=await propertyMember(user,s(document.propertyId));if(!boundProperty)throw new AccessError(403,'Property access required');
  await requireDocumentAccess(user,document,boundProperty);
  return jsonResponse({success:true,document:wireValue(document)});
}
export async function updateDocument(request:Request,id:string) {
  const user=await identity(request);
  let req:RecordData;try{req=await readObject(request,8192);}catch{throw new ApiError(400,'Invalid document update');}
  if(req.action==='rename'||req.action==='archive')return manageDocument(request,id,user,req);
  if(user.role!=='admin')throw new AccessError(403,'Administrator access required');
  if(Object.keys(req).some(key=>!['status','comment'].includes(key))||!['submitted','verified','rejected'].includes(s(req.status))||req.comment!==undefined&&(typeof req.comment!=='string'||req.comment.length>2000))throw new ApiError(400,'Invalid document status/comment');
  const ref=collection().doc(id),intentIds:string[]=[];
  await getDatabase().runTransaction(async tx=>{const snapshot=await tx.get(ref);if(!snapshot.exists)throw new ApiError(404,'Document not found');const before=snapshot.data()!,now=new Date();
    if(before.status===req.status&&s(before.adminComment)===s(req.comment))return;
    const property=await tx.get(getDatabase().collection(COLLECTIONS.properties).doc(s(before.propertyId)));if(!property.exists)throw new ApiError(404,'Property not found');
    await requireDocumentAccess(user,before,property.data()!,tx);
    const history=[...(Array.isArray(before.statusHistory)?before.statusHistory:[]),{status:req.status,comment:s(req.comment),actorUID:user.uid,at:now}];
    const activity=await stagePropertyActivity(tx,user,{...property.data(),id:s(before.propertyId)},{recordId:id,id:`${id}:review:${history.length}`,eventType:'document.reviewed',type:'document_upload',title:'Document review updated',details:`Document category: ${s(before.documentType).replaceAll('_',' ')}`,status:s(req.status),document:before});intentIds.push(...activity.ids);activity.write();
    tx.update(ref,{status:req.status,adminComment:s(req.comment),updatedAt:now,statusHistory:history});
  });
  dispatchNotificationIntents(intentIds);
  return jsonResponse({success:true,message:'Document report updated successfully'});
}
export async function deleteDocument(request:Request,id:string) {
  const user=await identity(request);const snapshot=await collection().doc(id).get();const document:RecordData|null=snapshot.exists?{...snapshot.data(),id}:null;if(!document)return failure('Document not found: document not found',404);
  const boundProperty=await propertyMember(user,s(document.propertyId));if(!boundProperty)throw new AccessError(403,'Property access required');
  await requireDocumentAccess(user,document,boundProperty);
  if(user.role!=='admin'&&user.uid!==document.userId)throw new AccessError(403,'Document access required');
  if(documentScope(document))return manageDocument(request,id,user,{action:'archive'});
  const managed=mediaId(document.fileUrl);
  if(managed){const ids:string[]=[];await deleteDocumentMedia(managed,id,user,async(tx,current,property)=>{const activity=await stagePropertyActivity(tx,user,{...property,id:s(current.propertyId)},{id,eventType:'document.removal_requested',type:'document_upload',title:'Document removal requested',details:'Secure file cleanup requested',status:'cleanup_pending',document:current});ids.push(...activity.ids);return activity.write;});dispatchNotificationIntents(ids);return jsonResponse({success:true,message:'Document and stored file deleted successfully'});}
  const intentIds:string[]=[];
  // Historical files require an approved migration, never arbitrary URL-based deletion.
  await getDatabase().runTransaction(async tx=>{
    const ref=collection().doc(id),fresh=await tx.get(ref);if(!fresh.exists)return;
    const current=fresh.data()!,property=await tx.get(getDatabase().collection(COLLECTIONS.properties).doc(s(current.propertyId)));
    if(!property.exists)throw new AccessError(403,'Property access required');
    requirePropertyMember(user,filePropertyRelationships(property.data()!));
    await requireDocumentAccess(user,current,property.data()!,tx);
    if(user.role!=='admin'&&user.uid!==current.userId)throw new AccessError(403,'Document deletion access required');
    const activity=await stagePropertyActivity(tx,user,{...property.data(),id:s(current.propertyId)},{id,eventType:'document.removed',type:'document_upload',title:'Document record removed',details:'Historical file cleanup requires separate approval',status:'approval_required',document:current});intentIds.push(...activity.ids);activity.write();
    tx.create(getDatabase().collection('legacy_storage_cleanup').doc(id),{documentId:id,propertyId:current.propertyId,fileUrl:current.fileUrl||'',status:'approval_required',requestedBy:user.uid,createdAt:new Date()});
    tx.delete(ref);
  });
  dispatchNotificationIntents(intentIds);
  return jsonResponse({success:true,message:'Document metadata removed',warning:'Historical object revocation is pending an approved storage migration'});
}

async function manageDocument(request:Request,id:string,user:Awaited<ReturnType<typeof identity>>,input:RecordData){
 if(Object.keys(input).some(key=>!['action','documentName','expectedUpdatedAt'].includes(key))||input.action==='rename'&&(typeof input.documentName!=='string'||!s(input.documentName).trim()||s(input.documentName).trim().length>150))throw new ApiError(400,'Enter a document name of 1 to 150 characters');
 const ref=collection().doc(id);let saved:RecordData|undefined;await getDatabase().runTransaction(async tx=>{
  const snapshot=await tx.get(ref);if(!snapshot.exists)throw new ApiError(404,'Document not found');const doc=snapshot.data()!;
  const property=await tx.get(getDatabase().collection(COLLECTIONS.properties).doc(s(doc.propertyId)));if(!property.exists)throw new ApiError(404,'Property not found');
  requirePropertyMember(user,filePropertyRelationships(property.data()!));await requireDocumentAccess(user,doc,property.data()!,tx);
  if(user.role!=='admin'&&doc.userId!==user.uid)throw new AccessError(403,'Only the uploader or administrator can manage this document');
  if(input.expectedUpdatedAt&&epoch(input.expectedUpdatedAt)!==epoch(doc.updatedAt))throw new ApiError(409,'Document changed; refresh before trying again');
  const now=new Date();saved={...doc,id};if(input.action==='archive'&&doc.archived===true||input.action==='rename'&&doc.documentName===s(input.documentName).trim())return;
  const history=[...(Array.isArray(doc.documentHistory)?doc.documentHistory:[]),{action:input.action,actorUID:user.uid,at:now,previousName:doc.documentName}];
  if(history.length>200)throw new ApiError(409,'Document history requires administrator review');
  const changes={...(input.action==='archive'?{archived:true}:{documentName:s(input.documentName).trim()}),documentHistory:history,updatedAt:now};saved={...doc,...changes,id};tx.update(ref,changes);
 });return jsonResponse({success:true,message:input.action==='archive'?'Document archived; original file retained':'Document name updated',document:saved?wireValue(saved):undefined});
}
