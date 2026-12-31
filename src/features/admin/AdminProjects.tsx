'use client';
import {useEffect,useRef,useState} from 'react';
import {apiFetch} from '@/lib/api-client';
import type {ProjectDraft} from '@/lib/new-project-domain';
import {
 PROJECT_UNIT_TYPES,
 PROJECT_MEDIA_LABELS,
 PROJECT_PLAN_KINDS,
 PROJECT_APPROVAL_DOCUMENT_KINDS,
 isProjectPlanKind,
 isProjectApprovalDocumentKind,
 isProjectPdfAllowedKind,
 isProjectPdfMedia,
 projectCarpetAreaBounds,
 type ProjectMediaKind,
} from '@/lib/new-project-domain';
import {appendProjectMedia,replaceProjectMediaItem,reorderProjectMedia,changeProjectUnitCategory,projectCategoryRemovalIssue} from '@/lib/project-editor-state';
import ProjectPresentation from '@/features/projects/ProjectPresentation';
import SessionMediaImage from '@/components/SessionMediaImage';
import {projectDraftIssues,projectFormIssues,projectPublishRequirements,type ProjectFormIssue} from '@/lib/project-form-validation';
import {AdminConstructionProgressEditor} from './AdminConstructionProgressEditor';
import styles from './AdminProjects.module.css';

type Category='residential'|'commercial'|'industrial';
type ProjectMediaItem=NonNullable<ProjectDraft['media']>[number];
type Row=ProjectDraft & {id:string;status:string;version:number;updatedAt?:unknown};
const labels=['Project Details','Project Location','Construction & RERA','Unit Types & Pricing','Amenities & Facilities','Photos, Floor Plans & Brochure','Review & Publish'];
const categoryOptions:Category[]=['residential','commercial','industrial'];
const unitTypeOptions:Record<Category,readonly string[]>=PROJECT_UNIT_TYPES;
const mediaLabels=PROJECT_MEDIA_LABELS;
const MAX_IMAGE_BYTES=10*1024*1024;
const MAX_PDF_BYTES=20*1024*1024;
const ALLOWED_IMAGE_TYPES=['image/jpeg','image/png','image/webp'];
const categoryLabel=(category:string)=>category.charAt(0).toUpperCase()+category.slice(1).replace('_',' ');
const phase=()=>({id:crypto.randomUUID(),name:'',registrationType:'unrecorded' as const,registrationNumber:'',exemptionReason:'',constructionStatus:'planned' as const,possessionDate:'',towers:0,floors:0,units:0});
const config=(category:Category,phaseId='')=>({id:crypto.randomUUID(),category,unitType:'',startingCarpetArea:0,endingCarpetArea:0,minimumPrice:0,maximumPrice:0,availability:'available' as const,phaseId});
const empty=():ProjectDraft=>{const firstPhase=phase();return {name:'',developerName:'',category:'residential',categories:['residential'],constructionStatus:'planned',description:'',location:{state:'',city:'',locality:'',address:'',pincode:'',mapUrl:''},phases:[firstPhase],configurations:[config('residential',firstPhase.id)],amenities:[],media:[],constructionProgress:[]};};
const updatedDate=(value:unknown)=>{const v=value as {seconds?:number;_seconds?:number}|null;const date=typeof value==='string'?new Date(value):v&&(v.seconds!==undefined||v._seconds!==undefined)?new Date(Number(v.seconds??v._seconds)*1000):null;return date&&!Number.isNaN(date.getTime())?date.toLocaleDateString('en-IN'):'Not recorded';};
const formatCurrency=(value:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(value);
async function call(path:string,method='GET',body?:unknown){const response=await apiFetch(path,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const data=await response.json();if(!response.ok)throw Error(data.message||'Request failed');return data;}
export default function AdminProjects(){
 const [rows,setRows]=useState<Row[]>([]),[cursor,setCursor]=useState(''),[next,setNext]=useState<string|null>(null),[query,setQuery]=useState(''),[appliedQuery,setAppliedQuery]=useState(''),[form,setForm]=useState<ProjectDraft|null>(null),[editing,setEditing]=useState<Row|null>(null),[step,setStep]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[feedback,setFeedback]=useState('');
 const [mediaKind,setMediaKind]=useState<ProjectMediaKind>('cover'),[mediaConfiguration,setMediaConfiguration]=useState(''),[mediaPhase,setMediaPhase]=useState(''),[issues,setIssues]=useState<ProjectFormIssue[]>([]),[uploadError,setUploadError]=useState(''),[unitUploadError,setUnitUploadError]=useState<Record<string,string>>({}),[uploadingKey,setUploadingKey]=useState('');const formRef=useRef<HTMLElement>(null);
 async function load(page='',search=appliedQuery){setBusy(true);setError('');try{const result=await call('/api/admin/projects?'+new URLSearchParams({q:search,...(page?{cursor:page}:{})}));setRows(result.projects);setAppliedQuery(search);setCursor(page);setNext(result.nextCursor);}catch(e){setError(e instanceof Error?e.message:'Could not load projects');}finally{setBusy(false);}}
 useEffect(()=>{void load();},[]);
 const dirty=!!form&&(!editing||JSON.stringify(form)!==JSON.stringify(Object.fromEntries(Object.keys(form).map(key=>[key,(editing as any)[key]]))));
 useEffect(()=>{const warn=(event:BeforeUnloadEvent)=>{if(dirty){event.preventDefault();event.returnValue='';}};const protect=(event:MouseEvent)=>{const target=event.target as HTMLElement;const navigation=target.closest?.('a[href],[role=tab]');if(dirty&&navigation&&!formRef.current?.contains(navigation)&&!window.confirm('Leave without saving your changes?')){event.preventDefault();event.stopPropagation();}};window.addEventListener('beforeunload',warn);document.addEventListener('click',protect,true);return()=>{window.removeEventListener('beforeunload',warn);document.removeEventListener('click',protect,true);};},[dirty]);
 function leaveEditor(){if(busy)return;if(dirty&&!window.confirm('Leave without saving your changes?'))return;setForm(null);void load();}
 const change=<K extends keyof ProjectDraft>(key:K,value:ProjectDraft[K])=>setForm(current=>current?{...current,[key]:value}:current);
 function edit(row:Row){const {id:_,status:__,version:___,...data}=row;const clean=empty();for(const key of Object.keys(clean) as Array<keyof ProjectDraft>)if((data as any)[key]!==undefined)(clean as any)[key]=(data as any)[key];if(!clean.phases.length)clean.phases=[phase()];if(!clean.configurations.length)clean.configurations=[config(clean.categories[0]||'residential',clean.phases.length===1?clean.phases[0].id:'')];const legacyArea=clean.configurations.some(item=>item.startingCarpetArea===undefined);clean.configurations=clean.configurations.map(item=>{const bounds=projectCarpetAreaBounds(item),convert=(value:number)=>bounds.unit==='sq_m'?Number((value*10.7639104167).toFixed(8)):value;return {...item,startingCarpetArea:convert(bounds.start),endingCarpetArea:convert(bounds.end),...(clean.phases.length===1&&!item.phaseId?{phaseId:clean.phases[0].id}:{})};});setEditing(row);setForm(clean);setStep(0);setError('');setFeedback(legacyArea?'Review the existing carpet area and save before publishing.':'');}
 function setProjectCategory(value:ProjectDraft['category']){
  const categories=value==='mixed_use'?categoryOptions.filter(category=>form.categories.includes(category)||form.configurations.some(item=>item.category===category)):[value];
  if(value==='mixed_use')for(const category of categoryOptions)if(categories.length<2&&!categories.includes(category))categories.push(category);
  setForm({...form,category:value,categories,configurations:form.configurations.map(item=>changeProjectUnitCategory(item,value==='mixed_use'?categories.includes(item.category)?item.category:categories[0]:value))});
 }
 async function save(){if(!form||busy)return;const invalid=projectDraftIssues(form);if(invalid.length){setIssues(invalid);setStep(invalid[0].step);setError('Check the highlighted fields before saving.');requestAnimationFrame(()=>formRef.current?.querySelector<HTMLElement>(`[data-project-field="${invalid[0].path}"]`)?.focus());return;}setIssues([]);setBusy(true);setError('');try{const result=await call(editing?'/api/admin/projects/'+encodeURIComponent(editing.id):'/api/admin/projects',editing?'PUT':'POST',editing?{version:editing.version,project:form}:{project:form});setEditing({...form,id:result.id,version:result.version,status:editing?.status||'draft'});setFeedback('Draft saved.');}catch(e){setError(e instanceof Error?e.message:'Could not save draft');}finally{setBusy(false);}}
 async function visibility(action:'publish'|'unpublish'){if(!editing||!form)return;const saved=Object.fromEntries(Object.keys(form).map(key=>[key,(editing as any)[key]]));if(action==='publish'&&JSON.stringify(saved)!==JSON.stringify(form)){setError('Save your changes before publishing.');return;}if(!window.confirm(action==='publish'?'Confirm that every photo and brochure has been reviewed and contains no direct developer contact details.':'Unpublish this project?'))return;setBusy(true);setError('');try{const result=await call('/api/admin/projects/'+encodeURIComponent(editing.id),'PUT',{action,version:editing.version,...(action==='publish'?{mediaReviewed:true}:{})});setEditing({...editing,version:result.version,status:action==='publish'?'published':'draft'});setFeedback(action==='publish'?'Project published.':'Project unpublished.');}catch(e){setError(e instanceof Error?e.message:'Could not update project');}finally{setBusy(false);}}
 async function archive(row:Row){if(!window.confirm(row.status==='published'?'Archive this published project? It will no longer be public.':'Archive this project draft?'))return;setBusy(true);try{await call('/api/admin/projects/'+encodeURIComponent(row.id),'PUT',{action:'archive',version:row.version});setFeedback('Project archived.');await load(cursor);}catch(e){setError(e instanceof Error?e.message:'Could not archive project');}finally{setBusy(false);}}
 function validateClientFile(kind:ProjectMediaKind,file:File):string{
  const isPdf=file.type==='application/pdf';
  const isImage=ALLOWED_IMAGE_TYPES.includes(file.type);
  if(kind==='brochure'&&!isPdf)return 'Choose a PDF file for project brochures.';
  if(!isProjectPdfAllowedKind(kind)&&!isImage)return 'Choose a JPEG, PNG or WebP image for this file type.';
  if(isProjectPdfAllowedKind(kind)&&!isPdf&&!isImage)return 'Choose a JPEG, PNG, WebP image or PDF file.';
  if(isPdf&&file.size>MAX_PDF_BYTES)return 'PDF files must be 20 MB or smaller.';
  if(isImage&&file.size>MAX_IMAGE_BYTES)return 'Images must be 10 MB or smaller.';
  if(!file.size)return 'Selected file is empty.';
  return '';
 }
 async function uploadAsset(file:File,kind:ProjectMediaKind,meta:{configurationId?:string;phaseId?:string;replaceUrl?:string;existing?:ProjectMediaItem}={}){
  if(!form||!editing)return;
  const key=meta.replaceUrl||`${kind}:${meta.configurationId||''}:${meta.phaseId||''}`;
  const setLocalError=(msg:string)=>{if(kind==='floor_plan'&&meta.configurationId)setUnitUploadError(prev=>({...prev,[meta.configurationId!]:msg}));else setUploadError(msg);};
  setLocalError('');
  const validation=validateClientFile(kind,file);
  if(validation){setLocalError(validation);return;}
  setBusy(true);setUploadingKey(key);setFeedback('Uploading…');setError('');
  try{
   const body=new FormData();body.set('file',file);
   const response=await apiFetch('/api/admin/projects/'+encodeURIComponent(editing.id)+'/media',{method:'POST',body});
   const result=await response.json();
   if(!response.ok)throw Error(result.message||'Upload failed');
   const fileType:'image'|'pdf'=result.type==='application/pdf'||result.fileType==='pdf'?'pdf':'image';
   const item:ProjectMediaItem={
    ...(meta.existing||{}),
    url:result.url,
    kind,
    configurationId:kind==='floor_plan'?(meta.configurationId||''):'',
    phaseId:meta.phaseId||'',
    brochureReviewed:kind==='brochure'?false:false,
    fileType,
    ...(isProjectApprovalDocumentKind(kind)?{publicApproved:false,documentReviewed:false}:{}),
   };
   setForm(current=>{
    if(!current)return current;
    return meta.replaceUrl?replaceProjectMediaItem(current,meta.replaceUrl,item):appendProjectMedia(current,item);
   });
   setFeedback('Upload complete. Save the draft to attach it.');
  }catch(e){setFeedback('');setLocalError(e instanceof Error?e.message:'Upload failed');}
  finally{setBusy(false);setUploadingKey('');}
 }
 async function upload(file:File){
  if(!form||!editing)return;
  setUploadError('');
  const associatedPhase=['phase_image','exemption_evidence'].includes(mediaKind)?(form.phases.length===1?form.phases[0].id:mediaPhase):((isProjectPlanKind(mediaKind)||isProjectApprovalDocumentKind(mediaKind))&&form.phases.length>1?mediaPhase:'');
  if(mediaKind==='floor_plan'&&!mediaConfiguration||['phase_image','exemption_evidence'].includes(mediaKind)&&!associatedPhase){setError('Choose the associated unit type or project phase first.');return;}
  await uploadAsset(file,mediaKind,{configurationId:mediaKind==='floor_plan'?mediaConfiguration:'',phaseId:associatedPhase});
 }
 const updateMediaItem=(url:string,patch:Partial<ProjectMediaItem>)=>setForm(current=>current?{...current,media:(current.media||[]).map(item=>item.url===url?{...item,...patch}:item)}:current);
 const removeMediaItem=(media:ProjectMediaItem)=>{
  if(!form||!window.confirm('Remove this file from the project?'))return;
  setForm({...form,phases:media.kind==='exemption_evidence'?form.phases.map(item=>item.id===media.phaseId?{...item,exemptionReviewed:false}:item):form.phases,media:(form.media||[]).filter(item=>item.url!==media.url)});
 };
 const moveMediaItem=(url:string,direction:-1|1,scope?:(item:ProjectMediaItem)=>boolean)=>setForm(current=>current?reorderProjectMedia(current,url,direction,scope):current);
 const issue=(path:string)=>issues.find(i=>i.path===path)?.message;
 const text=(label:string,value:string,onChange:(v:string)=>void,path='',key?:string)=><label key={key}>{label}<input data-project-field={path||undefined} aria-invalid={!!issue(path)||undefined} value={value} onChange={event=>{setIssues(v=>v.filter(i=>i.path!==path));onChange(event.target.value);}}/>{issue(path)&&<span className={styles.fieldError}>{issue(path)}</span>}</label>;
 const num=(label:string,value:number,onChange:(v:number)=>void,path='')=><label>{label}<input type="number" min="0" step="any" data-project-field={path||undefined} aria-invalid={!!issue(path)||undefined} value={Number.isFinite(value)&&value!==0?value:''} onChange={event=>{setIssues(v=>v.filter(i=>i.path!==path));onChange(event.target.value===''?0:event.target.valueAsNumber);}}/>{issue(path)&&<span className={styles.fieldError}>{issue(path)}</span>}</label>;
 function nextStep(){if(!form)return;const found=projectFormIssues(form,step);setIssues(found);if(found.length){requestAnimationFrame(()=>formRef.current?.querySelector<HTMLElement>(`[data-project-field="${found[0].path}"]`)?.focus());return;}setStep(step+1);}
 function selectDevelopmentType(type:'single'|'multiple'){
  if(type==='multiple'){
   if(form.phases.length<2)change('phases',form.phases.length?[...form.phases,phase()]:[phase(),phase()]);
   setError('');
   return;
  }
  if(form.phases.length>1){setError('Remove additional phases before switching to a single-phase project. Existing configurations and media are preserved.');return;}
  if(!form.phases.length)change('phases',[phase()]);
  setError('');
 }
 function removePhase(id:string){
  if(form.phases.length<=1)return;
  const linkedConfiguration=form.configurations.some(configuration=>configuration.phaseId===id);
  const linkedMedia=(form.media||[]).some(media=>media.phaseId===id&&['phase_image','exemption_evidence'].includes(media.kind));
  if(linkedConfiguration||linkedMedia){setError('Remove the phase-linked configuration and media before removing this phase.');return;}
  if(!window.confirm('Remove this phase?'))return;
  change('phases',form.phases.filter(item=>item.id!==id));
  setError('');
 }
 function addUnitType(){
  const category=form.categories[0]||'residential';
  const phaseId=form.phases.length===1?form.phases[0].id:'';
  change('configurations',[...form.configurations,config(category,phaseId)]);
 }
 function removeUnitType(id:string){
  if(form.configurations.length<=1){setError('Keep at least one unit type in the project.');return;}
  if((form.media||[]).some(media=>media.kind==='floor_plan'&&media.configurationId===id)){setError('Remove this unit type’s floor plan before removing the unit type.');return;}
  if(!window.confirm('Remove this unit type?'))return;
  change('configurations',form.configurations.filter(item=>item.id!==id));
  setError('');
 }
 function renderPhase(p:ProjectDraft['phases'][number],i:number){
  const set=(patch:Partial<typeof p>)=>change('phases',form.phases.map(item=>item.id===p.id?{...item,...patch}:item));
  const evidence=(form.media||[]).filter(media=>media.kind==='exemption_evidence'&&media.phaseId===p.id);
  return <fieldset key={p.id}><legend>{form.phases.length>1?`Phase ${i+1}`:'Phase details'}</legend><div className={styles.grid}>
   {text('Phase name *',p.name,value=>set({name:value}),`phases.${i}.name`)}
   <label>Construction status *<select value={p.constructionStatus} onChange={event=>set({constructionStatus:event.target.value as typeof p.constructionStatus})}>{['planned','under_construction','ready'].map(value=><option key={value} value={value}>{categoryLabel(value)}</option>)}</select></label>
   <label>Expected possession date<input type="date" data-project-field={`phases.${i}.possessionDate`} aria-invalid={!!issue(`phases.${i}.possessionDate`)||undefined} value={p.possessionDate} onChange={event=>set({possessionDate:event.target.value})}/>{issue(`phases.${i}.possessionDate`)&&<span className={styles.fieldError}>{issue(`phases.${i}.possessionDate`)}</span>}</label>
   <label>RERA registration status *<select data-project-field={`phases.${i}.registrationType`} aria-invalid={!!issue(`phases.${i}.registrationType`)||undefined} value={p.registrationType} onChange={event=>{const registrationType=event.target.value as typeof p.registrationType;set({registrationType,exemptionReviewed:false,registrationNumber:registrationType==='registered'?p.registrationNumber:'',exemptionReason:registrationType==='exempt'?p.exemptionReason:''});}}>{[['registered','Registered'],['exempt','Exempt'],['unrecorded','Pending Registration']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>{issue(`phases.${i}.registrationType`)&&<span className={styles.fieldError}>{issue(`phases.${i}.registrationType`)}</span>}</label>
   {p.registrationType==='registered'&&text('RERA registration number *',p.registrationNumber,value=>set({registrationNumber:value}),`phases.${i}.registrationNumber`)}
   {p.registrationType==='exempt'&&<div className={styles.exemptionFields}>{text('Exemption details *',p.exemptionReason,value=>set({exemptionReason:value,exemptionReviewed:false}),`phases.${i}.exemptionReason`)}<small>Upload and review evidence in Photos, Floor Plans & Brochure.</small></div>}
   {num('Total towers',p.towers,value=>set({towers:value}),`phases.${i}.towers`)}
   {num('Total floors',p.floors,value=>set({floors:value}),`phases.${i}.floors`)}
   {num('Total units',p.units,value=>set({units:value}),`phases.${i}.units`)}
  </div>{form.phases.length>1&&i>0&&<button type="button" onClick={()=>removePhase(p.id)}>Remove phase</button>}</fieldset>;
 }
 if(!form)return <section className={styles.workspace}><header><h2>Projects</h2><button className={styles.primary} type="button" onClick={()=>{setEditing(null);setForm(empty());setStep(0);setError('');setIssues([]);setFeedback('');}}>Create Project</button></header>{error&&<p role="alert">{error}</p>}{feedback&&<p role="status">{feedback}</p>}<form className={styles.listSearch} onSubmit={e=>{e.preventDefault();void load('',query);}}>{text('Find a project',query,setQuery)}<button disabled={busy}>Search</button></form>{busy&&<p role="status">Loading projects…</p>}{!busy&&!rows.length&&<p>{next?'No matches in this batch. Continue to search more projects.':'No projects found.'}</p>}<ul className={styles.projectList}>{rows.map(row=><li key={row.id}><div><strong>{row.name||'Untitled project'}</strong><p>{[[row.location.locality,row.location.city].filter(Boolean).join(', '),categoryLabel(row.status)].filter(Boolean).join(' · ')}</p><small>Updated {updatedDate(row.updatedAt)}</small></div><div className={styles.actions}><button type="button" onClick={()=>edit(row)} disabled={row.status==='archived'}>Edit</button>{row.status!=='archived'&&<button type="button" onClick={()=>{edit(row);setStep(6);}}>{row.status==='published'?'Publication options':'Review & Publish'}</button>}<button type="button" onClick={()=>void archive(row)} disabled={row.status==='archived'||busy}>Archive</button></div></li>)}</ul><div className={styles.actions}>{cursor&&<button type="button" onClick={()=>void load()}>First page</button>}{next&&<button type="button" disabled={busy} onClick={()=>void load(next)}>Next</button>}</div></section>;
 return <section ref={formRef} className={styles.workspace}><header><h2>{editing?'Edit Project':'Create Project'}</h2><button type="button" disabled={busy} onClick={leaveEditor}>Back to Projects</button></header><div className={styles.stepProgress}><span>Step {step+1} of {labels.length}: {labels[step]}</span><progress value={step+1} max={labels.length} aria-label={`Step ${step+1} of ${labels.length}`}/></div>{error&&<p role="alert">{error}</p>}{feedback&&<p role="status">{feedback}</p>}
 {step===0&&<div className={styles.grid}>{text('Project name *',form.name,v=>change('name',v),'name')}{text('Developer name *',form.developerName,v=>change('developerName',v),'developerName')}<label>Project category *<select value={form.category} onChange={event=>setProjectCategory(event.target.value as ProjectDraft['category'])}>{[...categoryOptions,'mixed_use'].map(value=><option key={value} value={value}>{categoryLabel(value)}</option>)}</select></label>{form.category==='mixed_use'&&<fieldset data-project-field="categories" tabIndex={-1}><legend>Included categories *</legend>{issue('categories')&&<span className={styles.fieldError}>{issue('categories')}</span>}{categoryOptions.map(value=><label key={value}><input type="checkbox" checked={form.categories.includes(value)} onChange={event=>{const reason=event.target.checked?'':projectCategoryRemovalIssue(form,value);if(reason){setError(reason);return;}setError('');change('categories',event.target.checked?[...form.categories,value]:form.categories.filter(category=>category!==value));}}/>{categoryLabel(value)}</label>)}</fieldset>}<label>Project construction status<select value={form.constructionStatus} onChange={event=>change('constructionStatus',event.target.value as ProjectDraft['constructionStatus'])}>{['planned','under_construction','ready'].map(value=><option key={value} value={value}>{categoryLabel(value)}</option>)}</select></label><label>Project description<textarea data-project-field="description" aria-invalid={!!issue('description')||undefined} maxLength={5000} value={form.description} onChange={event=>change('description',event.target.value)}/>{issue('description')&&<span className={styles.fieldError}>{issue('description')}</span>}</label></div>}
 {step===1&&<div className={styles.grid}>{(['state','city','locality','address','pincode','mapUrl'] as const).map(key=>text(({state:'State *',city:'City *',locality:'Locality *',address:'Street address',pincode:'PIN code',mapUrl:'Map location'})[key],form.location[key],value=>change('location',{...form.location,[key]:value}),'location.'+key,'project-location-'+key))}</div>}
 {step===2&&<div><fieldset className={styles.developmentType}><legend>Project development type</legend><div><label><input type="radio" name="projectDevelopmentType" checked={form.phases.length<=1} onChange={()=>selectDevelopmentType('single')}/>Single Phase Project</label><label><input type="radio" name="projectDevelopmentType" checked={form.phases.length>1} onChange={()=>selectDevelopmentType('multiple')}/>Multiple Phase Project</label></div></fieldset>{form.phases.map(renderPhase)}{form.phases.length>1&&<button type="button" onClick={()=>change('phases',[...form.phases,phase()])} data-project-field="phases">Add phase</button>}{issue('phases')&&<span className={styles.fieldError}>{issue('phases')}</span>}<AdminConstructionProgressEditor form={form} editing={!!editing} busy={busy} uploadingKey={uploadingKey} issue={issue} onChange={next=>change('constructionProgress',next)} onUploadPhoto={async(file,towerId,updateId)=>{if(!editing||!form)return;const validation=validateClientFile('construction_photo',file);if(validation){setError(validation);return;}const key=updateId?`construction:${towerId}:${updateId}`:`construction:${towerId}`;setBusy(true);setUploadingKey(key);setError('');setFeedback('Uploading construction photo…');try{const body=new FormData();body.set('file',file);const response=await apiFetch('/api/admin/projects/'+encodeURIComponent(editing.id)+'/media',{method:'POST',body});const result=await response.json();if(!response.ok)throw Error(result.message||'Upload failed');const mediaItem:ProjectMediaItem={url:result.url,kind:'construction_photo',configurationId:'',phaseId:'',brochureReviewed:false,fileType:'image'};setForm(current=>{if(!current)return current;const nextMedia=appendProjectMedia(current,mediaItem).media||[];const nextProgress=(current.constructionProgress||[]).map(t=>t.id!==towerId?t:updateId?{...t,updates:(t.updates||[]).map(u=>u.id===updateId?{...u,photoUrls:[...(u.photoUrls||[]),result.url]}:u)}:{...t,photoUrls:[...(t.photoUrls||[]),result.url]});return {...current,media:nextMedia,constructionProgress:nextProgress};});setFeedback('Photo uploaded. Save the draft to attach it.');}catch(e){setFeedback('');setError(e instanceof Error?e.message:'Upload failed');}finally{setBusy(false);setUploadingKey('');}}} onRemovePhoto={(url,towerId,updateId)=>{if(!window.confirm('Remove this construction photo?'))return;setForm(current=>{if(!current)return current;return {...current,constructionProgress:(current.constructionProgress||[]).map(t=>t.id!==towerId?t:updateId?{...t,updates:(t.updates||[]).map(u=>u.id===updateId?{...u,photoUrls:(u.photoUrls||[]).filter(p=>p!==url)}:u)}:{...t,photoUrls:(t.photoUrls||[]).filter(p=>p!==url)}),media:(current.media||[]).filter(m=>m.url!==url)};});}}/></div>}
 {step===3&&<div>{form.configurations.map((unit,index)=>{const set=(patch:Partial<typeof unit>)=>change('configurations',form.configurations.map(item=>item.id===unit.id?{...item,...patch}:item));const category=unit.category,options=unitTypeOptions[category]||[];return <fieldset key={unit.id}><legend>Unit Type {index+1}</legend><div className={styles.grid}>
  {form.categories.length===1?<label>Property category<input value={categoryLabel(form.categories[0])} readOnly/></label>:<label>Property category<select data-project-field={`configurations.${index}.category`} aria-invalid={!!issue(`configurations.${index}.category`)||undefined} value={unit.category} onChange={event=>set(changeProjectUnitCategory(unit,event.target.value as Category))}>{form.categories.map(value=><option key={value} value={value}>{categoryLabel(value)}</option>)}</select></label>}
  <label>Unit type *<select data-project-field={`configurations.${index}.unitType`} aria-invalid={!!issue(`configurations.${index}.unitType`)||undefined} value={unit.unitType} onChange={event=>{setIssues(current=>current.filter(item=>item.path!==`configurations.${index}.unitType`));set({unitType:event.target.value});}}><option value="">Select unit type</option>{options.map(value=><option key={value} value={value}>{value}</option>)}</select>{issue(`configurations.${index}.unitType`)&&<span className={styles.fieldError}>{issue(`configurations.${index}.unitType`)}</span>}</label>
  {form.phases.length===1?<label>Project phase<input value={form.phases[0].name||'Phase 1'} readOnly/></label>:<label>Project phase *<select data-project-field={`configurations.${index}.phaseId`} aria-invalid={!!issue(`configurations.${index}.phaseId`)||undefined} value={unit.phaseId} onChange={event=>{setIssues(current=>current.filter(item=>item.path!==`configurations.${index}.phaseId`));set({phaseId:event.target.value});}}><option value="">Select project phase</option>{form.phases.map(item=><option key={item.id} value={item.id}>{item.name||'Unnamed phase'}</option>)}</select>{issue(`configurations.${index}.phaseId`)&&<span className={styles.fieldError}>{issue(`configurations.${index}.phaseId`)}</span>}</label>}
  <div className={styles.areaRange}>{num('Starting Carpet Area (sq. ft.) *',unit.startingCarpetArea||0,value=>set({startingCarpetArea:value}),`configurations.${index}.startingCarpetArea`)}{num('Ending Carpet Area (sq. ft.) *',unit.endingCarpetArea||0,value=>set({endingCarpetArea:value}),`configurations.${index}.endingCarpetArea`)}</div>
  {num('Starting price (₹) *',unit.minimumPrice,value=>set({minimumPrice:value}),`configurations.${index}.minimumPrice`)}
  {num('Maximum price (₹)',unit.maximumPrice,value=>set({maximumPrice:value}),`configurations.${index}.maximumPrice`)}
  <label>Availability status<select value={unit.availability} onChange={event=>set({availability:event.target.value as typeof unit.availability})}>{[['available','Available'],['limited','Limited availability'],['unavailable','Unavailable']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
  {unit.minimumPrice>0&&<p className={styles.pricePreview}>Price: {formatCurrency(unit.minimumPrice)}{unit.maximumPrice>unit.minimumPrice?` – ${formatCurrency(unit.maximumPrice)}`:''}</p>}
 </div>
 <div className={styles.unitPlans}>
  <div className={styles.unitPlansHeader}>
   <h4>Floor Plans (Optional)</h4>
   <small>JPG, PNG, WebP (up to 10 MB) or PDF (up to 20 MB)</small>
  </div>
  {!editing&&<p className={styles.mutedNote}>Save the draft to enable floor plan uploads.</p>}
  {unitUploadError[unit.id]&&<p role="alert" className={styles.fieldError}>{unitUploadError[unit.id]}</p>}
  <label className={styles.inlineUpload}>
   <span>{uploadingKey===`floor_plan:${unit.id}:`?'Uploading floor plan…':'+ Upload floor plan'}</span>
   <input type="file" disabled={!editing||busy} accept="image/jpeg,image/png,image/webp,application/pdf" onChange={event=>{const file=event.target.files?.[0];if(file)void uploadAsset(file,'floor_plan',{configurationId:unit.id});event.target.value='';}}/>
  </label>
  {(form.media||[]).filter(m=>m.kind==='floor_plan'&&m.configurationId===unit.id).map((plan,planIndex,unitPlans)=>{
   const globalIndex=(form.media||[]).findIndex(item=>item.url===plan.url);
   const pdf=isProjectPdfMedia(plan);
   const areaInvalid=plan.exactCarpetArea!==undefined&&(()=>{const b=projectCarpetAreaBounds(unit),f=b.unit==='sq_m'?10.7639104167:1;return b.start>0&&b.end>=b.start&&(plan.exactCarpetArea!<b.start*f-0.0001||plan.exactCarpetArea!>b.end*f+0.0001);})();
   return <div key={plan.url} className={styles.planCard}>
    <div className={styles.planPreview}>
     {pdf?<a href={plan.url} target="_blank" rel="noopener noreferrer">Open PDF plan</a>:<SessionMediaImage src={plan.url} alt={plan.title||`${unit.unitType||'Unit'} floor plan ${planIndex+1}`} width={140} height={96}/>}
    </div>
    <div className={styles.planFields}>
     <label>Plan title / variant<input value={plan.title||''} placeholder={`e.g., Type ${String.fromCharCode(65+planIndex)} Layout`} maxLength={160} onChange={event=>updateMediaItem(plan.url,{title:event.target.value||undefined})}/></label>
     <label>Exact carpet area (sq. ft.)<input type="number" min="0" step="any" data-project-field={`media.${globalIndex}.exactCarpetArea`} aria-invalid={areaInvalid||!!issue(`media.${globalIndex}.exactCarpetArea`)||undefined} value={plan.exactCarpetArea??''} onChange={event=>updateMediaItem(plan.url,{exactCarpetArea:event.target.value===''?undefined:event.target.valueAsNumber})}/>{(areaInvalid||issue(`media.${globalIndex}.exactCarpetArea`))&&<span className={styles.fieldError}>{issue(`media.${globalIndex}.exactCarpetArea`)||'Enter a carpet area within this unit’s range.'}</span>}</label>
     <label className={styles.planFullRow}>Description (optional)<input value={plan.description||''} maxLength={1000} placeholder="Key layout highlights" onChange={event=>updateMediaItem(plan.url,{description:event.target.value||undefined})}/></label>
    </div>
    <div className={styles.planActions}>
     <label className={styles.replaceButton}><span>Replace</span><input type="file" disabled={!editing||busy} accept="image/jpeg,image/png,image/webp,application/pdf" onChange={event=>{const file=event.target.files?.[0];if(file)void uploadAsset(file,'floor_plan',{configurationId:unit.id,replaceUrl:plan.url,existing:plan});event.target.value='';}}/></label>
     {planIndex>0&&<button type="button" aria-label="Move floor plan up" onClick={()=>moveMediaItem(plan.url,-1,item=>item.kind==='floor_plan'&&item.configurationId===unit.id)}>↑</button>}
     {planIndex<unitPlans.length-1&&<button type="button" aria-label="Move floor plan down" onClick={()=>moveMediaItem(plan.url,1,item=>item.kind==='floor_plan'&&item.configurationId===unit.id)}>↓</button>}
     <button type="button" onClick={()=>removeMediaItem(plan)}>Remove</button>
    </div>
   </div>;
  })}
 </div>
 <button type="button" onClick={()=>removeUnitType(unit.id)}>Remove Unit Type</button></fieldset>;})}
 <button type="button" onClick={addUnitType}>+ Add Another Unit Type</button>{issue('configurations')&&<span className={styles.fieldError}>{issue('configurations')}</span>}</div>}
 {step===4&&<label>Amenities & facilities (one per line)<textarea value={form.amenities.join('\n')} onChange={event=>change('amenities',event.target.value.split('\n'))}/></label>}
 {step===5&&<div className={styles.fileWorkspace} data-project-field="media" tabIndex={-1}>
  {uploadError&&<p role="alert" className={styles.fullSpan}>{uploadError}</p>}
  {!editing&&<p className={styles.fullSpan}>Save the draft to enable file uploads.</p>}
  <label>Project file type<select value={mediaKind} onChange={event=>setMediaKind(event.target.value as ProjectMediaKind)}>
   <optgroup label="Photos & Brochure">{(['cover','gallery','phase_image','brochure','floor_plan','exemption_evidence'] as ProjectMediaKind[]).map(value=><option key={value} value={value}>{mediaLabels[value]}</option>)}</optgroup>
   <optgroup label="Plans & Architecture">{PROJECT_PLAN_KINDS.map(value=><option key={value} value={value}>{mediaLabels[value]}</option>)}</optgroup>
   <optgroup label="Approvals & Documents">{PROJECT_APPROVAL_DOCUMENT_KINDS.map(value=><option key={value} value={value}>{mediaLabels[value]}</option>)}</optgroup>
  </select></label>
  {mediaKind==='floor_plan'&&<label>Unit type<select value={mediaConfiguration} onChange={event=>setMediaConfiguration(event.target.value)}><option value="">Select unit type</option>{form.configurations.map((unit,index)=><option key={unit.id} value={unit.id}>{unit.unitType||`Unit Type ${index+1}`}</option>)}</select></label>}
  {(['phase_image','exemption_evidence'].includes(mediaKind)||isProjectPlanKind(mediaKind)||isProjectApprovalDocumentKind(mediaKind))&&form.phases.length>1&&<label>Project phase{isProjectPlanKind(mediaKind)||isProjectApprovalDocumentKind(mediaKind)?' (optional)':' *'}<select value={mediaPhase} onChange={event=>setMediaPhase(event.target.value)}><option value="">{isProjectPlanKind(mediaKind)||isProjectApprovalDocumentKind(mediaKind)?'All phases / Project-wide':'Select project phase'}</option>{form.phases.map(item=><option key={item.id} value={item.id}>{item.name||'Unnamed phase'}</option>)}</select></label>}
  <label>Upload {mediaLabels[mediaKind].toLowerCase()} *<input type="file" disabled={!editing||busy} accept={mediaKind==='brochure'?'application/pdf':isProjectPdfAllowedKind(mediaKind)?'application/pdf,image/jpeg,image/png,image/webp':'image/jpeg,image/png,image/webp'} onChange={event=>{const file=event.target.files?.[0];if(file)void upload(file);event.target.value='';}}/><small>{mediaKind==='brochure'?'PDF up to 20 MB':isProjectPdfAllowedKind(mediaKind)?'JPG, PNG, WebP (up to 10 MB) or PDF (up to 20 MB)':'JPG, PNG or WebP up to 10 MB'}</small></label>
  {issue('media')&&<span className={styles.fieldError}>{issue('media')}</span>}
  {form.phases.map((p,i)=>p.registrationType==='exempt'&&<fieldset key={p.id} className={styles.fullSpan}><legend>{p.name||'Phase'} · exemption review</legend><div data-project-field={`phases.${i}.exemptionEvidence`} tabIndex={-1}>{(form.media||[]).some(m=>m.kind==='exemption_evidence'&&m.phaseId===p.id)?'Private evidence attached':'Upload private evidence for this phase.'}{issue(`phases.${i}.exemptionEvidence`)&&<span className={styles.fieldError}>{issue(`phases.${i}.exemptionEvidence`)}</span>}</div><label className={styles.reviewField}><input type="checkbox" data-project-field={`phases.${i}.exemptionReviewed`} checked={p.exemptionReviewed===true} onChange={e=>change('phases',form.phases.map(item=>item.id===p.id?{...item,exemptionReviewed:e.target.checked}:item))}/>Admin reviewed exemption details and evidence</label>{issue(`phases.${i}.exemptionReviewed`)&&<span className={styles.fieldError}>{issue(`phases.${i}.exemptionReviewed`)}</span>}<small>Save evidence before recording review.</small></fieldset>)}
  {([
   ['Photos & Floor Plans',(m:ProjectMediaItem)=>['cover','gallery','phase_image','floor_plan'].includes(m.kind)],
   ['Plans & Architecture',(m:ProjectMediaItem)=>isProjectPlanKind(m.kind)],
   ['Project Brochure',(m:ProjectMediaItem)=>m.kind==='brochure'],
   ['Approvals & Documents',(m:ProjectMediaItem)=>isProjectApprovalDocumentKind(m.kind)],
   ['RERA Exemption Evidence',(m:ProjectMediaItem)=>m.kind==='exemption_evidence'],
  ] as const).map(([groupTitle,predicate])=>{
   const items=(form.media||[]).filter(predicate);
   if(!items.length)return null;
   return <section key={groupTitle} className={styles.mediaGroup}>
    <h3>{groupTitle}</h3>
    {groupTitle==='Approvals & Documents'&&<p className={styles.mutedNote}>Uploaded documents are private by default and are not independently verified by PropBank. Only documents explicitly reviewed and marked public appear on the public project page.</p>}
    {items.map((media,groupIndex)=>{
     const index=(form.media||[]).findIndex(item=>item.url===media.url);
     const pdf=isProjectPdfMedia(media);
     const isDoc=isProjectApprovalDocumentKind(media.kind);
     const isPlan=isProjectPlanKind(media.kind);
     const unitName=media.kind==='floor_plan'?form.configurations.find(c=>c.id===media.configurationId)?.unitType:'';
     const phaseName=media.phaseId?form.phases.find(p=>p.id===media.phaseId)?.name:'';
     return <div key={media.url} className={styles.mediaItem}>
      <div className={styles.mediaThumb}>
       {pdf?<a href={media.url} target="_blank" rel="noopener noreferrer">{media.kind==='brochure'?'Open private brochure':media.kind==='exemption_evidence'?'Open private evidence':'Open PDF'}</a>:<SessionMediaImage src={media.url} alt={media.title||mediaLabels[media.kind]} width={120} height={80}/>}
      </div>
      <div className={styles.mediaMeta}>
       <div className={styles.mediaBadges}>
        <strong>{mediaLabels[media.kind]}</strong>
        {unitName&&<span>{unitName}</span>}
        {phaseName&&form.phases.length>1&&<span>{phaseName}</span>}
        {isDoc&&<span className={media.publicApproved&&media.documentReviewed?styles.badgePublic:styles.badgePrivate}>{media.publicApproved&&media.documentReviewed?'Public-safe':'Private'}</span>}
       </div>
       {(isPlan||isDoc||media.kind==='brochure')&&<div className={styles.mediaFieldsGrid}>
        <label>Title (optional)<input value={media.title||''} maxLength={160} placeholder={mediaLabels[media.kind]} onChange={event=>updateMediaItem(media.url,{title:event.target.value||undefined})}/></label>
        {isPlan&&<label>Description (optional)<input value={media.description||''} maxLength={1000} onChange={event=>updateMediaItem(media.url,{description:event.target.value||undefined})}/></label>}
        {isDoc&&<>
         <label>Issuing authority<input value={media.issuingAuthority||''} maxLength={160} onChange={event=>updateMediaItem(media.url,{issuingAuthority:event.target.value||undefined})}/></label>
         <label>Reference number<input value={media.referenceNumber||''} maxLength={120} onChange={event=>updateMediaItem(media.url,{referenceNumber:event.target.value||undefined})}/></label>
         <label>Issue date<input type="date" value={media.issueDate||''} onChange={event=>updateMediaItem(media.url,{issueDate:event.target.value||undefined})}/></label>
         <label>Approval scope / floors<input value={media.approvalScope||''} maxLength={500} onChange={event=>updateMediaItem(media.url,{approvalScope:event.target.value||undefined})}/></label>
        </>}
       </div>}
       {media.kind==='brochure'&&<label className={styles.reviewField}><input type="checkbox" data-project-field={`media.${index}.brochureReviewed`} aria-invalid={!!issue(`media.${index}.brochureReviewed`)||undefined} checked={media.brochureReviewed} onChange={event=>updateMediaItem(media.url,{brochureReviewed:event.target.checked})}/>Reviewed for public release and contact details{issue(`media.${index}.brochureReviewed`)&&<span className={styles.fieldError}>{issue(`media.${index}.brochureReviewed`)}</span>}</label>}
       {isDoc&&<div className={styles.docReviewRow}>
        <label className={styles.reviewField}><input type="checkbox" checked={media.documentReviewed===true} onChange={event=>updateMediaItem(media.url,{documentReviewed:event.target.checked,...(!event.target.checked?{publicApproved:false}:{})})}/>Reviewed for public release and contact details</label>
        <label className={styles.reviewField}><input type="checkbox" disabled={media.documentReviewed!==true} checked={media.publicApproved===true} onChange={event=>updateMediaItem(media.url,{publicApproved:event.target.checked})}/>Show on public project page</label>
       </div>}
      </div>
      <div className={styles.mediaActions}>
       <label className={styles.replaceButton}><span>Replace</span><input type="file" disabled={!editing||busy} accept={media.kind==='brochure'?'application/pdf':isProjectPdfAllowedKind(media.kind)?'application/pdf,image/jpeg,image/png,image/webp':'image/jpeg,image/png,image/webp'} onChange={event=>{const file=event.target.files?.[0];if(file)void uploadAsset(file,media.kind,{configurationId:media.configurationId,phaseId:media.phaseId,replaceUrl:media.url,existing:media});event.target.value='';}}/></label>
       <button type="button" onClick={()=>removeMediaItem(media)}>Remove file</button>
       {groupIndex>0&&<button type="button" aria-label="Move file up" onClick={()=>moveMediaItem(media.url,-1,predicate)}>↑</button>}
       {groupIndex<items.length-1&&<button type="button" aria-label="Move file down" onClick={()=>moveMediaItem(media.url,1,predicate)}>↓</button>}
      </div>
     </div>;
    })}
   </section>;
  })}
 </div>}
 {step===6&&<div className={styles.reviewWorkspace}><p className={styles.previewLabel}>Private preview{dirty?' · Unsaved changes':''}</p><ProjectPresentation project={form} preview/>{projectPublishRequirements(form).length>0&&<div role="status"><strong>Before publishing</strong><ul>{[...new Set(projectPublishRequirements(form))].map(item=><li key={item}>{item}</li>)}</ul></div>}{editing&&<div className={styles.actions}><button type="button" className={styles.primary} disabled={busy||dirty||projectPublishRequirements(form).length>0} onClick={()=>void visibility('publish')}>{editing.status==='published'?'Publish changes':'Publish project'}</button>{editing.status==='published'&&<button type="button" disabled={busy} onClick={()=>void visibility('unpublish')}>Unpublish</button>}</div>}</div>}
 <div className={styles.actions}>{step>0&&<button type="button" onClick={()=>{setIssues([]);setStep(step-1);}}>Previous</button>}{step<labels.length-1&&<button type="button" className={styles.primary} onClick={nextStep}>Next</button>}<button type="button" disabled={busy} onClick={()=>void save()}>{busy?'Please wait…':'Save Draft'}</button></div></section>;
}
