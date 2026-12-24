import 'server-only';
import {createHash} from 'node:crypto';
import {mergeWorkspaceEntries} from '../../document-workspace-view';
import {AccessError,type AuthenticatedUser} from '../auth';
import {ApiError,jsonResponse} from '../http';
import {getDatabase,COLLECTIONS} from '../firestore';
import {documentPage,validId} from '../query-pages';
import {fileFields,legacyFileUrl,mediaId} from '../file-projection';
import {checkDocumentAccess,privateLeaseEvidence} from './document-access';
import {epoch} from './domain-contracts';
import {authorizedOwnerUID} from '../permissions';
import type {RecordData} from './contracts';
const sources=['documents','inspection_reports','service_requests','admin_notifications'] as const;
export async function workspaceDocuments(request:Request,user:AuthenticatedUser,property:RecordData){
 const owner=user.uid===authorizedOwnerUID(property),admin=user.role==='admin';
 let positions:Record<string,string|null>=Object.fromEntries(sources.map(source=>[source,'']));
 const cursor=new URL(request.url).searchParams.get('cursor');if(cursor){try{if(cursor.length>12000)throw Error();const decoded=JSON.parse(Buffer.from(cursor,'base64url').toString());if(decoded.uid!==user.uid||decoded.propertyId!==property.id||Object.keys(decoded.positions).sort().join()!==[...sources].sort().join()||Object.values(decoded.positions).some(value=>value!==null&&(typeof value!=='string'||value!==''&&!validId(value))))throw Error();positions=decoded.positions;}catch{throw new ApiError(400,'Invalid documents page; refresh the workspace');}}
 const rows:RecordData[]=[],db=getDatabase();
 await Promise.all(sources.map(async source=>{
  if(positions[source]===null)return;
  const page=await documentPage(db.collection(source).where('propertyId','==',property.id),25,positions[source]||'');positions[source]=page.nextCursor;
  for(const snapshot of page.docs){const record:RecordData={...snapshot.data(),id:snapshot.id};
   if(source==='documents'){
    try{await checkDocumentAccess(user,record,property);}catch(error){if(error instanceof AccessError)continue;throw error;}
    rows.push({...record,fileKey:typeof record.fileUrl==='string'&&record.fileUrl?(mediaId(record.fileUrl)?'media:'+mediaId(record.fileUrl):'legacy:'+createHash('sha256').update(record.fileUrl).digest('hex')):undefined,accessLabel:record.sharingScope==='private'?'Uploader and Admin':record.sharingScope==='admin'?'Admin only':privateLeaseEvidence(record,property)||property.listingType==='manage'?'Owner and Admin':undefined,documentName:typeof record.documentName==='string'&&record.documentName.trim()?record.documentName:'Document',documentType:typeof record.documentType==='string'?record.documentType:'Other',fileUrl:typeof record.fileUrl==='string'?record.fileUrl:'',uploaderRole:typeof record.uploaderRole==='string'?record.uploaderRole:'',userName:typeof record.userName==='string'?record.userName:'',statusHistory:Array.isArray(record.statusHistory)?record.statusHistory:[],documentHistory:Array.isArray(record.documentHistory)?record.documentHistory:[],source,canManage:admin||record.userId===user.uid,canDelete:admin||record.userId===user.uid});continue;
   }
   const uploader=record.userId||record.userUID;
   if(!admin&&!owner&&uploader!==user.uid)continue;
   if(source==='admin_notifications'&&!['legal_service_request','other_service_request','service_request'].includes(String(record.type)))continue;
   if(source==='inspection_reports')rows.push({id:`inspection_reports:${snapshot.id}:report`,entryKind:'report',propertyId:property.id,documentName:record.reportType==='on_possession'?'Possession inspection':record.reportType==='on_handover'?'Handover inspection':'Inspection report',documentType:'inspection_report',fileUrl:'',source,userId:uploader,userName:record.userName||'',createdAt:record.createdAt,status:record.status||'recorded',report:typeof record.report==='string'?record.report:'',keysDetails:typeof record.keysDetails==='string'?record.keysDetails:'',otherDetails:typeof record.otherDetails==='string'?record.otherDetails:'',sharingScope:'workflow',canManage:false,canDelete:false,workflowPath:`/inspection-report/${encodeURIComponent(String(property.id))}?from=documents`});

   for(const field of fileFields[source]||[]){const raw=record[field],values=Array.isArray(raw)?raw:[raw];for(let index=0;index<values.length;index++){const value=values[index];if(typeof value!=='string'||!value)continue;
    let contentType=value.startsWith('data:')?value.slice(5,value.indexOf(';')):/\.pdf(?:[?#]|$)/i.test(value)?'application/pdf':/\.png(?:[?#]|$)/i.test(value)?'image/png':/\.jpe?g(?:[?#]|$)/i.test(value)?'image/jpeg':'';
    const assetId=mediaId(value);if(assetId){const asset=(await db.collection('storage_objects').doc(assetId).get()).data();contentType=typeof asset?.contentType==='string'?asset.contentType:contentType;let allowed=true;for(const binding of (asset?.bindings||[]).filter((item:RecordData)=>item.collection==='documents')){const attached=(await db.collection('documents').doc(binding.id).get()).data();if(attached?.sharingScope){try{await checkDocumentAccess(user,attached,property);}catch(error){if(!(error instanceof AccessError))throw error;allowed=false;break;}}}if(!allowed)continue;}

    rows.push({id:`${source}:${snapshot.id}:${field}:${index}`,propertyId:property.id,documentName:`${source==='inspection_reports'?(record.reportType==='on_handover'?'Handover':'Possession')+' inspection':record.serviceName||record.title||'Service request'} — ${field.replace(/([A-Z])/g,' $1').replace(/File|Image/g,'').trim()}${values.length>1?' '+(index+1):''}`,documentType:source==='inspection_reports'?'inspection_report':'service_attachment',fileKey:assetId?'media:'+assetId:'legacy:'+createHash('sha256').update(value).digest('hex'),contentType,fileUrl:mediaId(value)?value:legacyFileUrl(source,snapshot.id,field,Array.isArray(raw)?index:undefined),source,userId:uploader,userName:record.userName||'',uploaderRole:record.userRole||'',createdAt:record.createdAt||record.timestamp,status:record.status||'recorded',sharingScope:'workflow',canManage:false,canDelete:false,workflowPath:`/${source==='inspection_reports'?'inspection-report':source==='service_requests'?'request-services':record.type==='legal_service_request'?'legal-services':'other-services'}/${encodeURIComponent(String(property.id))}${source==='inspection_reports'?'?from=documents':''}`});
   }}
  }
 }));
 rows.sort((a,b)=>epoch(b.createdAt)-epoch(a.createdAt)||String(a.id).localeCompare(String(b.id)));
 const tenancies=await db.collection(COLLECTIONS.tenants).where('propertyId','==',property.id).limit(51).get();
 if(tenancies.docs.length>50)throw new ApiError(409,'Tenancy selection requires administrator review');
 const active=tenancies.docs.map(doc=>({...doc.data(),id:doc.id} as RecordData)).filter(t=>t.ownerUID===property.ownerUID&&t.isActive===true&&t.linkConfirmationRequired!==true&&t.userUID&&(owner||admin||t.userUID===user.uid)&&((property.tenants||[]) as RecordData[]).some((row:RecordData)=>row.id===t.id&&row.userUID===t.userUID&&row.isActive===true&&row.linkConfirmationRequired!==true)).map(t=>({id:t.id,label:[t.firstName,t.lastName].filter(Boolean).join(' ')||'Linked tenancy'}));
 return jsonResponse({success:true,documents:mergeWorkspaceEntries([],rows),nextCursor:Object.values(positions).some(value=>value!==null)?Buffer.from(JSON.stringify({uid:user.uid,propertyId:property.id,positions})).toString('base64url'):null,capabilities:{canUpload:admin||owner||active.length>0||tenancies.docs.length===0&&((property.tenants||[]) as RecordData[]).some(t=>t.userUID===user.uid&&t.isActive===true&&t.linkConfirmationRequired!==true),canCreateInspection:admin||owner||active.length>0||tenancies.docs.length===0&&((property.tenants||[]) as RecordData[]).some(t=>t.userUID===user.uid&&t.isActive===true&&t.linkConfirmationRequired!==true),role:admin?'Admin':owner?'Owner':'Tenant',scopes:[...(admin?['admin']:[]),'private','property',...(active.length&&!['pre_leased','manage'].includes(String(property.listingType))?['tenancy']:[])],tenancies:active},property:{id:property.id,title:property.title,unitNumber:property.unitNumber}});
}
