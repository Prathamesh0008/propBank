import 'server-only';
import {createHash} from 'node:crypto';
export const projectSnapshotDigest=(snapshot:unknown)=>createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
import {projectDraftSchema,projectPublicationIssues,projectCarpetAreaBounds,isProjectApprovalDocumentKind,isProjectPdfMedia} from '@/lib/new-project-domain';
import {getDatabase} from '../firestore';
import {ApiError,jsonResponse} from '../http';
import {projectSortKeys} from '@/lib/project-sort-index';

// Public projection is an allowlist. No builder contacts, internal audit data,
// storage keys or draft content are returned.
const keys=['name','developerName','category','categories','constructionStatus','description','location','phases','configurations','amenities','media','constructionProgress'] as const;
export function publicProject(id:string,raw:FirebaseFirestore.DocumentData){
 if(raw.status!=='published'||raw.publicApproved!==true)return null;
 const source=raw.publishedSnapshot||raw,input=Object.fromEntries(keys.filter(key=>source[key]!==undefined).map(key=>[key,source[key]])),parsed=projectDraftSchema.safeParse(input);
 const trustedReview=!!raw.publishedSnapshot&&raw.publicationReview?.snapshotDigest===projectSnapshotDigest(raw.publishedSnapshot);
 if(!parsed.success||projectPublicationIssues(parsed.data,!trustedReview).length)return null;
 const p=parsed.data;
 // User-authored text may contain direct contact details; fail closed until it
 // has been cleaned rather than leaking them through any public projection.
 const publishedProgress=(p.constructionProgress||[]).filter(t=>t.status==='published').map(t=>({...t,updates:(t.updates||[]).filter(u=>u.status==='published')}));
 const publishedConstructionPhotoUrls=new Set<string>(publishedProgress.flatMap(t=>[...(t.photoUrls||[]),...(t.updates||[]).flatMap(u=>u.photoUrls||[])]));
 const publicMediaSource=(p.media||[]).filter(m=>m.kind!=='exemption_evidence'&&(m.kind!=='construction_photo'||publishedConstructionPhotoUrls.has(m.url))&&(m.kind!=='brochure'||m.brochureReviewed)&&(!isProjectApprovalDocumentKind(m.kind)||m.publicApproved===true&&m.documentReviewed===true));
 const text=[p.name,p.developerName,p.description,p.location.state,p.location.city,p.location.locality,...p.amenities,...p.configurations.map(c=>c.unitType),...p.phases.flatMap(v=>[v.name,v.registrationNumber,v.exemptionReason]),...publicMediaSource.flatMap(m=>[m.title||'',m.description||'',m.issuingAuthority||'',m.approvalScope||'']),...publishedProgress.flatMap(t=>[t.towerName,t.currentStage,t.nextMilestone||'',t.description||'',...(t.milestones||[]).map(m=>m.remarks||''),...(t.updates||[]).flatMap(u=>[u.currentStage,u.milestoneChanges||'',u.description||''])])];
 if(text.some(value=>/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(value)||/\b(?:https?:\/\/|www\.)/i.test(value)||/(?:\+?91)?[6-9]\d{9}/.test(value.replace(/[\s().-]/g,''))))return null;
 const projectMediaUrl=(rawUrl:string)=>`/api/projects/${encodeURIComponent(id)}/media/${rawUrl.slice(11,47)}${rawUrl.endsWith('#file.pdf')?'#file.pdf':''}`;
 const media=publicMediaSource.map(m=>{const pdf=isProjectPdfMedia(m);return {kind:m.kind,configurationId:m.configurationId,phaseId:m.phaseId,url:projectMediaUrl(m.url),...(m.title?{title:m.title}:{}),...(m.description?{description:m.description}:{}),...(m.exactCarpetArea!==undefined?{exactCarpetArea:m.exactCarpetArea}:{}),...(m.issuingAuthority?{issuingAuthority:m.issuingAuthority}:{}),...(m.referenceNumber?{referenceNumber:m.referenceNumber}:{}),...(m.issueDate?{issueDate:m.issueDate}:{}),...(m.approvalScope?{approvalScope:m.approvalScope}:{}),...(pdf?{fileType:'pdf' as const}:{fileType:'image' as const}),...(m.kind==='brochure'?{brochureReviewed:m.brochureReviewed}:{}),...(isProjectApprovalDocumentKind(m.kind)?{publicApproved:true,documentReviewed:true}:{})};});
 const constructionProgress=publishedProgress.map(t=>({...t,photoUrls:(t.photoUrls||[]).map(projectMediaUrl),updates:(t.updates||[]).map(u=>({...u,photoUrls:(u.photoUrls||[]).map(projectMediaUrl)}))}));
 return {id,name:p.name,developerName:p.developerName,category:p.category,categories:p.categories,constructionStatus:p.constructionStatus,description:p.description,location:{state:p.location.state,city:p.location.city,locality:p.location.locality},phases:p.phases.map(({id,name,registrationType,registrationNumber,exemptionReason,constructionStatus,possessionDate,towers,floors,units})=>({id,name,registrationType,registrationNumber,exemptionReason,constructionStatus,possessionDate,towers,floors,units})),configurations:p.configurations,amenities:p.amenities,media,...(constructionProgress.length?{constructionProgress}:{})};
}
type Published=NonNullable<ReturnType<typeof publicProject>>;
export function matchingProjectConfigurations(project:Published,params:URLSearchParams){
 const term=(name:string)=>String(params.get(name)||'').trim().toLocaleLowerCase().slice(0,100);
 const q=term('q');if(q&&![project.name,project.developerName,project.location.city,project.location.locality,project.location.state].some(v=>v.toLocaleLowerCase().includes(q)))return [];
 const location=term('location'),name=term('name'),developer=term('developer'),category=term('category'),unit=term('unit'),bhk=term('bhk'),status=term('status');
 if(bhk&&!['1','2','3','4','5+'].includes(bhk))throw new ApiError(400,'Invalid BHK');
 if(location&&![project.location.city,project.location.locality,project.location.state].some(v=>v.toLocaleLowerCase().includes(location)))return [];
 if(name&&!project.name.toLocaleLowerCase().includes(name)||developer&&!project.developerName.toLocaleLowerCase().includes(developer)||status&&project.constructionStatus!==status)return [];
 const min=Number(params.get('min')||0),max=params.get('max')?Number(params.get('max')):Infinity,minArea=Number(params.get('minArea')||0),maxArea=params.get('maxArea')?Number(params.get('maxArea')):Infinity,possession=params.get('possessionBefore')||'';
 if(!Number.isFinite(min)||min<0||Number.isNaN(max)||max<min||!Number.isFinite(minArea)||minArea<0||Number.isNaN(maxArea)||maxArea<minArea||possession&&!/^\d{4}-\d{2}-\d{2}$/.test(possession))throw new ApiError(400,'Invalid search range');
 return project.configurations.filter(c=>{const area=projectCarpetAreaBounds(c),factor=area.unit==='sq_m'?10.7639104167:1,match=/^(\d+)\s*(\+)?\s*bhk(\+)?$/i.exec(c.unitType.trim()),bedrooms=match?Number(match[1]):0,bhkMatch=!bhk||c.category==='residential'&&!!match&&(bhk==='5+'?bedrooms>=5:bedrooms===Number(bhk)&&!match[2]&&!match[3]);return (!category||c.category===category)&&(!unit||c.unitType.toLocaleLowerCase().includes(unit))&&bhkMatch&&c.minimumPrice<=max&&(c.maximumPrice||c.minimumPrice)>=min&&area.end*factor>=minArea&&area.start*factor<=maxArea&&(!possession||project.phases.some(p=>p.id===c.phaseId&&!!p.possessionDate&&p.possessionDate<=possession));});
}
export function projectMatches(project:Published,params:URLSearchParams){return matchingProjectConfigurations(project,params).length>0;}
const searchResult=(p:Published,params:URLSearchParams)=>({...p,matchingConfigurationIds:matchingProjectConfigurations(p,params).map(c=>c.id)});
/** At most four 26-document queries; the cursor tracks every consumed record. */
async function scanProjectMatches(base:FirebaseFirestore.Query,params:URLSearchParams,after:string,field=''){
 const results:Published[]=[];let last=after,hasMore=false;
 for(let batch=0;batch<4;batch++){
  const query=last?base.startAfter(last):base;let snapshot:FirebaseFirestore.QuerySnapshot;
  try{snapshot=await query.get();}catch(error){if(['9','FAILED_PRECONDITION'].includes(String((error as {code?:unknown}).code)))throw new ApiError(503,'Project search is temporarily unavailable. Please try again later.');throw error;}
  let consumed=0;for(const doc of snapshot.docs.slice(0,25)){consumed++;const raw=doc.data();last=field?String(raw[field]||''):doc.id;const item=publicProject(doc.id,raw);if(item){if(field&&projectSortKeys(doc.id,item)[field]!==last)throw new ApiError(503,'Project search requires maintenance. Please try again later.');if(projectMatches(item,params))results.push(item);}if(results.length===12)break;}
  hasMore=snapshot.docs.length>consumed;if(!hasMore||results.length===12)break;
 }
 return {results,last,hasMore};
}
let projectSortIndexCache:{ready:boolean;expiresAt:number}|null=null;
async function isProjectSortIndexReady(){
 if(projectSortIndexCache&&projectSortIndexCache.expiresAt>Date.now())return projectSortIndexCache.ready;
 const ready=(await getDatabase().collection('siteSettings').doc('project_sort_index_v1').get()).data()?.ready===true;
 projectSortIndexCache={ready,expiresAt:Date.now()+(ready?300_000:60_000)};
 return ready;
}
export async function searchProjects(request:Request){
 const params=new URL(request.url).searchParams,sort=params.get('sort')||'reference';
 if(sort==='reference'){
  const cursor=params.get('cursor')||'';if(cursor&&!/^[A-Za-z0-9_-]{1,100}$/.test(cursor))throw new ApiError(400,'Invalid project cursor');
  const base=getDatabase().collection('new_projects').where('status','==','published').orderBy('__name__').limit(26);
  const {results,last,hasMore}=await scanProjectMatches(base,params,cursor);return jsonResponse({success:true,projects:results.map(p=>searchResult(p,params)),hasMore,nextCursor:hasMore?last:null,order:'reference',cursorMode:true});
 }
 if(!['name','name_desc','price','price_desc'].includes(sort))throw new ApiError(400,'Invalid sort');
 const ready=await isProjectSortIndexReady();
 if(ready){
  const field=sort.startsWith('name')?'projectSortName':'projectSortPrice',direction=sort.endsWith('_desc')?'desc':'asc',cursor=params.get('cursor')||'';let key='';
  if(Number(params.get('page')||1)>1&&!cursor)throw new ApiError(409,'Project search changed. Restart your search.');
  if(cursor){if(!/^[A-Za-z0-9_-]{1,1500}$/.test(cursor))throw new ApiError(400,'Invalid project cursor');try{const data=JSON.parse(Buffer.from(cursor,'base64url').toString('utf8'));if(data.sort!==sort||typeof data.key!=='string'||data.key.length>500||!data.key.includes('\u0000'))throw Error();key=data.key;}catch{throw new ApiError(400,'Invalid project cursor');}}
  const base=getDatabase().collection('new_projects').where('status','==','published').orderBy(field,direction).limit(26);
  const {results,last,hasMore}=await scanProjectMatches(base,params,key,field);return jsonResponse({success:true,projects:results.map(p=>searchResult(p,params)),hasMore,nextCursor:hasMore?Buffer.from(JSON.stringify({sort,key:last})).toString('base64url'):null,order:sort,cursorMode:true});
 }
 const page=Number(params.get('page')||1);if(!Number.isInteger(page)||page<1||page>100)throw new ApiError(400,'Invalid page');
 const snapshot=await getDatabase().collection('new_projects').where('status','==','published').limit(501).get();
 if(snapshot.docs.length>500)throw new ApiError(503,'Name and price sorting are temporarily unavailable. Choose Default order.');
 const projects=snapshot.docs.map(doc=>publicProject(doc.id,doc.data())).filter((value):value is Published=>!!value).filter(value=>projectMatches(value,params));
 projects.sort((a,b)=>{const ka=projectSortKeys(a.id,a),kb=projectSortKeys(b.id,b),field=sort.startsWith('name')?'projectSortName':'projectSortPrice';return (ka[field]<kb[field]?-1:ka[field]>kb[field]?1:0)*(sort.endsWith('_desc')?-1:1);});
 const size=12;return jsonResponse({success:true,projects:projects.slice((page-1)*size,page*size).map(p=>searchResult(p,params)),page,hasMore:projects.length>page*size});
}
export async function getPublicProject(_request:Request,id:string){
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(id))throw new ApiError(404,'Project unavailable');const doc=await getDatabase().collection('new_projects').doc(id).get();const project=doc.exists?publicProject(doc.id,doc.data()||{}):null;if(!project)throw new ApiError(404,'Project unavailable');return jsonResponse({success:true,project});
}
