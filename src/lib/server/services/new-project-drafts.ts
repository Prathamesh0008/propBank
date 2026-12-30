import 'server-only';
import {randomUUID} from 'node:crypto';
import {projectDraftSchema,projectPublicationIssues,isProjectApprovalDocumentKind,isProjectPdfAllowedKind} from '@/lib/new-project-domain';
import {requireUser} from '../auth';
import {requireAdmin} from '../permissions';
import {getDatabase} from '../firestore';
import {ApiError,jsonResponse} from '../http';
import {readObject} from './domain-contracts';
import {prepareMediaBindings} from './media';
import {mediaId} from '../file-projection';
import {publicProject,projectSnapshotDigest} from './public-projects';
import {projectSortKeys} from '@/lib/project-sort-index';

// Draft fields remain private while publication copies an explicitly reviewed snapshot.
const collection=()=>getDatabase().collection('new_projects');
const validId=(id:string)=>/^[A-Za-z0-9_-]{1,100}$/.test(id);
async function admin(request:Request){const user=await requireUser(request);requireAdmin(user);return user;}
function parse(input:unknown){const parsed=projectDraftSchema.safeParse(input);if(!parsed.success)throw new ApiError(400,'Check project details, phases and configurations');return parsed.data;}
export async function listProjectDrafts(request:Request){
 await admin(request);const params=new URL(request.url).searchParams,cursor=params.get('cursor')||'';
 if(cursor&&!validId(cursor))throw new ApiError(400,'Invalid page');
 const term=(params.get('q')||'').trim().toLocaleLowerCase().slice(0,160);
 const items:FirebaseFirestore.DocumentData[]=[];let after=cursor,hasMore=false;
 for(let batch=0;batch<(term?4:1);batch++){
  let query:FirebaseFirestore.Query=collection().orderBy('__name__').limit(26);if(after)query=query.startAfter(after);
  const result=await query.get();let consumed=0;
  for(const doc of result.docs.slice(0,25)){consumed++;after=doc.id;const row=doc.data();if(!term||[row.name,row.developerName,row.location?.city,row.location?.locality].some(v=>String(v||'').toLocaleLowerCase().includes(term)))items.push({...row,id:doc.id});if(items.length===25)break;}
  hasMore=result.docs.length>consumed;if(items.length===25||!hasMore)break;
 }
 return jsonResponse({success:true,projects:items,nextCursor:hasMore?after:null});
}
export async function createProjectDraft(request:Request){
 const user=await admin(request),input=await readObject(request,512*1024);if(Object.keys(input).some(key=>key!=='project'))throw new ApiError(400,'Invalid project request');
 const project=parse(input.project),id=randomUUID(),now=new Date();if(project.media?.length)throw new ApiError(400,'Create the draft before attaching project media');
 await collection().doc(id).create({...project,status:'draft',version:1,createdAt:now,updatedAt:now,createdBy:user.uid,updatedBy:user.uid});
 return jsonResponse({success:true,id,version:1},201);
}
export async function getProjectDraft(request:Request,id:string){
 await admin(request);if(!validId(id))throw new ApiError(404,'Project not found');const doc=await collection().doc(id).get();if(!doc.exists)throw new ApiError(404,'Project not found');
 return jsonResponse({success:true,project:{...doc.data(),id:doc.id}});
}
export async function updateProjectDraft(request:Request,id:string){
 const user=await admin(request);if(!validId(id))throw new ApiError(404,'Project not found');const input=await readObject(request,512*1024);
 if(Object.keys(input).some(key=>!['project','version','action','mediaReviewed'].includes(key))||!Number.isSafeInteger(input.version)||Number(input.version)<1)throw new ApiError(400,'Invalid project update');
 if(input.action!==undefined&&!['archive','publish','unpublish'].includes(String(input.action)))throw new ApiError(400,'Unsupported project action');
 const project=input.action?null:parse(input.project),ref=collection().doc(id);
 await getDatabase().runTransaction(async tx=>{const snapshot=await tx.get(ref),before=snapshot.data();if(!before)throw new ApiError(404,'Project not found');if(before.version!==input.version)throw new ApiError(409,'Project changed. Reload before saving.');if(!['draft','published'].includes(before.status))throw new ApiError(409,'This project cannot be edited');if(before.status==='published'&&!before.publishedSnapshot&&!input.action)throw new ApiError(409,'This older published project requires review before editing');
  const media=project?.media??before.media??[];const publishedMedia=before.status==='published'?(before.publishedSnapshot?.media||[]):[];for(const item of [...media,...publishedMedia]){const asset=(await tx.get(getDatabase().collection('storage_objects').doc(mediaId(item.url)!))).data();if(!asset||asset.projectMediaProjectId!==id||!['pending','attached'].includes(asset.status)||(asset.bindings||[]).some((b:{collection:string;id:string})=>b.collection!=='new_projects'||b.id!==id)||item.kind==='brochure'&&asset.contentType!=='application/pdf'||isProjectPdfAllowedKind(item.kind)&&!['application/pdf','image/webp'].includes(asset.contentType)||!isProjectPdfAllowedKind(item.kind)&&asset.contentType!=='image/webp')throw new ApiError(400,'Media must be uploaded for this project and match its intended use');}
  const reviewAudit=Array.isArray(before.exemptionReviewAudit)?[...before.exemptionReviewAudit]:[];
  if(project)for(const phase of project.phases){const prior=(before.phases||[]).find((p:{id:string})=>p.id===phase.id),oldEvidence=(before.media||[]).filter((m:{kind:string;phaseId:string})=>m.kind==='exemption_evidence'&&m.phaseId===phase.id).map((m:{url:string})=>m.url).sort(),newEvidence=media.filter((m:{kind:string;phaseId:string})=>m.kind==='exemption_evidence'&&m.phaseId===phase.id).map((m:{url:string})=>m.url).sort();const changed=!prior||prior.registrationType!==phase.registrationType||prior.exemptionReason!==phase.exemptionReason||JSON.stringify(oldEvidence)!==JSON.stringify(newEvidence);if(phase.exemptionReviewed===true&&(phase.registrationType!=='exempt'||!phase.exemptionReason.trim()||newEvidence.length===0||changed))throw new ApiError(409,'Save exemption details and evidence before recording review');if((prior?.exemptionReviewed===true)!==(phase.exemptionReviewed===true)){if(reviewAudit.length>=500)throw new ApiError(409,'Exemption review history limit reached');reviewAudit.push({phaseId:phase.id,decision:phase.exemptionReviewed?'reviewed':'review_withdrawn',actorUID:user.uid,at:new Date()});}}
  let publishedSnapshot=before.publishedSnapshot,status=before.status,publicApproved=before.publicApproved===true;
  if(input.action==='publish'){const clean=parse(Object.fromEntries(['name','developerName','category','categories','constructionStatus','description','location','phases','configurations','amenities','media','constructionProgress'].filter(k=>before[k]!==undefined).map(k=>[k,before[k]])));const issues=projectPublicationIssues(clean);if(issues.length)throw new ApiError(400,issues.join('. '));if(input.mediaReviewed!==true)throw new ApiError(400,'Confirm that all public media has been reviewed for direct contact details');if((clean.media||[]).filter(m=>m.kind==='cover').length!==1)throw new ApiError(400,'Add exactly one cover image');if((clean.media||[]).some(m=>m.kind==='brochure'&&!m.brochureReviewed))throw new ApiError(400,'Review each brochure before publishing');if(!publicProject(id,{...clean,status:'published',publicApproved:true}))throw new ApiError(400,'Review public project text and remove direct contact details');const pubProgress=(clean.constructionProgress||[]).filter(t=>t.status==='published').map(t=>({...t,updates:(t.updates||[]).filter(u=>u.status==='published')}));const pubConstructionUrls=new Set(pubProgress.flatMap(t=>[...(t.photoUrls||[]),...(t.updates||[]).flatMap(u=>u.photoUrls||[])]));publishedSnapshot={...clean,constructionProgress:pubProgress,media:(clean.media||[]).filter(m=>m.kind!=='exemption_evidence'&&(m.kind!=='construction_photo'||pubConstructionUrls.has(m.url))&&(!isProjectApprovalDocumentKind(m.kind)||m.publicApproved===true&&m.documentReviewed===true))};status='published';publicApproved=true;}
  if(input.action==='unpublish'||input.action==='archive'){status=input.action==='archive'?'archived':'draft';publicApproved=false;publishedSnapshot=null;}
  const retained=status==='published'?(publishedSnapshot?.media||[]):[];const next={...(project||{}),media,projectMedia:[...new Set([...media,...retained].map((item:{url:string})=>item.url))]};const sortKeys=status==='published'&&publishedSnapshot?projectSortKeys(id,publishedSnapshot):{projectSortName:null,projectSortPrice:null};const bind=await prepareMediaBindings(tx,user,'new_projects',id,'',next,before);bind();tx.update(ref,{...next,...sortKeys,exemptionReviewAudit:reviewAudit,status,publicApproved,publishedSnapshot:publishedSnapshot||null,publicationReview:input.action==='publish'?{snapshotDigest:projectSnapshotDigest(publishedSnapshot)}:status==='published'?(before.publicationReview||null):null,version:Number(before.version)+1,updatedAt:new Date(),updatedBy:user.uid});});
 return jsonResponse({success:true,id,version:Number(input.version)+1});
}
