import {z} from 'zod';
import {PROPERTY_CONFIGURATIONS} from './property-category';
import {constructionProgressArraySchema, type TowerConstructionProgress} from './construction-progress';
export type {TowerConstructionProgress};

export const PROJECT_UNIT_TYPES = {
 residential:['1 RK',...PROPERTY_CONFIGURATIONS,'Studio','Villa','Penthouse'],
 commercial:['Office Space','Office','Retail Shop','Shop','Showroom'],
 industrial:['Warehouse','Industrial Unit','Industrial Shed'],
} as const;
export function compatibleProjectUnit(category:keyof typeof PROJECT_UNIT_TYPES,unit:string){return !unit||category==='residential'&&/^(?:[1-9]|1[0-9]|20)\sBHK$/.test(unit)||(PROJECT_UNIT_TYPES[category] as readonly string[]).includes(unit);}

export const PROJECT_PLAN_KINDS = [
 'master_layout_plan',
 'site_development_plan',
 'typical_floor_plan',
 'architectural_elevation',
 'building_tower_layout',
 'parking_layout',
 'landscape_amenities_layout',
] as const;

export const PROJECT_APPROVAL_DOCUMENT_KINDS = [
 'rera_certificate',
 'sanctioned_building_plan',
 'approved_layout_plan',
 'commencement_certificate',
 'occupancy_certificate',
 'completion_certificate',
 'fire_noc',
 'environmental_clearance',
 'title_legal_document',
 'other_approval',
] as const;

export const PROJECT_MEDIA_KINDS = [
 'cover',
 'gallery',
 'floor_plan',
 'phase_image',
 'brochure',
 'exemption_evidence',
 'construction_photo',
 ...PROJECT_PLAN_KINDS,
 ...PROJECT_APPROVAL_DOCUMENT_KINDS,
] as const;

export type ProjectPlanKind = typeof PROJECT_PLAN_KINDS[number];
export type ProjectApprovalDocumentKind = typeof PROJECT_APPROVAL_DOCUMENT_KINDS[number];
export type ProjectMediaKind = typeof PROJECT_MEDIA_KINDS[number];

export const PROJECT_MEDIA_LABELS: Record<ProjectMediaKind, string> = {
 cover: 'Cover photo',
 gallery: 'Project photo',
 floor_plan: 'Floor plan',
 phase_image: 'Phase photo',
 brochure: 'Project brochure',
 exemption_evidence: 'RERA exemption evidence',
 construction_photo: 'Construction site photo',
 master_layout_plan: 'Master layout plan',
 site_development_plan: 'Site development plan',
 typical_floor_plan: 'Typical floor plan',
 architectural_elevation: 'Architectural elevation',
 building_tower_layout: 'Building or tower layout',
 parking_layout: 'Parking layout',
 landscape_amenities_layout: 'Landscape and amenities layout',
 rera_certificate: 'RERA registration certificate',
 sanctioned_building_plan: 'Sanctioned building plan',
 approved_layout_plan: 'Approved layout plan',
 commencement_certificate: 'Commencement certificate',
 occupancy_certificate: 'Occupancy certificate',
 completion_certificate: 'Completion certificate',
 fire_noc: 'Fire NOC',
 environmental_clearance: 'Environmental clearance',
 title_legal_document: 'Title or legal document',
 other_approval: 'Other relevant approval',
};

export const PROJECT_PDF_ALLOWED_KINDS: readonly ProjectMediaKind[] = [
 'floor_plan',
 'brochure',
 'exemption_evidence',
 ...PROJECT_PLAN_KINDS,
 ...PROJECT_APPROVAL_DOCUMENT_KINDS,
];

export const isProjectPlanKind = (kind: string): kind is ProjectPlanKind =>
 (PROJECT_PLAN_KINDS as readonly string[]).includes(kind);
export const isProjectApprovalDocumentKind = (kind: string): kind is ProjectApprovalDocumentKind =>
 (PROJECT_APPROVAL_DOCUMENT_KINDS as readonly string[]).includes(kind);
export const isProjectPdfAllowedKind = (kind: string): boolean =>
 (PROJECT_PDF_ALLOWED_KINDS as readonly string[]).includes(kind);
export const isProjectPdfMedia = (media: {url?: string; fileType?: string; kind?: string}): boolean =>
 media.fileType === 'pdf' || Boolean(media.url?.endsWith('#file.pdf')) || media.kind === 'brochure';

/** Explicit project-only fields: contact details and private documents are never exposed publicly. */
const name=z.string().trim().max(160);
const short=z.string().trim().max(500);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value,'Invalid date');
const optionalDate=z.union([date,z.literal('')]);
export const projectCategory=z.enum(['residential','commercial','industrial']);
const phase=z.object({id:name,name,registrationType:z.enum(['registered','exempt','unrecorded']),registrationNumber:short,exemptionReason:short,exemptionReviewed:z.boolean().optional(),constructionStatus:z.enum(['planned','under_construction','ready']),possessionDate:optionalDate,towers:z.number().int().min(0).max(1000),floors:z.number().int().min(0).max(300),units:z.number().int().min(0).max(100000)}).strict();
const configuration=z.object({id:name,category:projectCategory,unitType:name,startingCarpetArea:z.number().nonnegative().max(10000000).optional(),endingCarpetArea:z.number().nonnegative().max(10000000).optional(),carpetArea:z.number().nonnegative().max(10000000).optional(),areaUnit:z.enum(['sq_ft','sq_m']).optional(),minimumPrice:z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),maximumPrice:z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),availability:z.enum(['available','limited','unavailable']),phaseId:name}).strict().superRefine((value,ctx)=>{if(value.maximumPrice&&value.maximumPrice<value.minimumPrice)ctx.addIssue({code:'custom',path:['maximumPrice'],message:'Maximum price must be at least the starting price'});if((value.startingCarpetArea===undefined)!==(value.endingCarpetArea===undefined))ctx.addIssue({code:'custom',path:[value.startingCarpetArea===undefined?'startingCarpetArea':'endingCarpetArea'],message:'Enter both carpet area values'});if(value.startingCarpetArea!==undefined&&value.endingCarpetArea!==undefined&&value.endingCarpetArea<value.startingCarpetArea)ctx.addIssue({code:'custom',path:['endingCarpetArea'],message:'Ending carpet area must be at least the starting area'});});
const projectMedia=z.object({
 url:z.string().regex(/^\/api\/media\/[a-f0-9-]{36}(?:#file\.pdf)?$/),
 kind:z.enum(PROJECT_MEDIA_KINDS),
 configurationId:name,
 phaseId:name,
 brochureReviewed:z.boolean(),
 title:name.optional(),
 description:z.string().trim().max(1000).optional(),
 exactCarpetArea:z.number().positive().max(10000000).optional(),
 issuingAuthority:name.optional(),
 referenceNumber:z.string().trim().max(120).optional(),
 issueDate:optionalDate.optional(),
 approvalScope:short.optional(),
 publicApproved:z.boolean().optional(),
 documentReviewed:z.boolean().optional(),
 fileType:z.enum(['image','pdf']).optional(),
}).strict();
export const projectDraftSchema=z.object({name,developerName:name,category:z.enum(['residential','commercial','industrial','mixed_use']),categories:z.array(projectCategory).max(3),constructionStatus:z.enum(['planned','under_construction','ready']),description:z.string().trim().max(5000),location:z.object({state:name,city:name,locality:name,address:short,pincode:z.string().trim().max(12),mapUrl:z.string().trim().max(2048)}).strict(),phases:z.array(phase).max(50),configurations:z.array(configuration).max(200),amenities:z.array(name).max(100),media:z.array(projectMedia).max(150).optional(),constructionProgress:constructionProgressArraySchema.optional()}).strict().superRefine((value,ctx)=>{
 const categories=new Set(value.categories),ids=new Set<string>();
 if(categories.size!==value.categories.length)ctx.addIssue({code:'custom',path:['categories'],message:'Categories must be unique'});
 if(value.category!=='mixed_use'&&(categories.size!==1||!categories.has(value.category)))ctx.addIssue({code:'custom',path:['categories'],message:'Categories must match the project category'});
 if(value.category==='mixed_use'&&categories.size<2)ctx.addIssue({code:'custom',path:['categories'],message:'Mixed-use projects require at least two categories'});
 value.phases.forEach((p,i)=>{if(!p.id||ids.has(p.id))ctx.addIssue({code:'custom',path:['phases',i,'id'],message:'Phase reference must be unique'});ids.add(p.id);});
 const unitIds=new Set<string>();const unitById=new Map<string,typeof value.configurations[number]>();
 value.configurations.forEach((unit,i)=>{if(!unit.id||unitIds.has(unit.id))ctx.addIssue({code:'custom',path:['configurations',i,'id'],message:'Configuration reference must be unique'});unitIds.add(unit.id);unitById.set(unit.id,unit);if(!compatibleProjectUnit(unit.category,unit.unitType))ctx.addIssue({code:'custom',path:['configurations',i,'unitType'],message:'Choose a unit type valid for this category'});if(!categories.has(unit.category))ctx.addIssue({code:'custom',path:['configurations',i,'category'],message:'Configuration category must belong to the project'});if(unit.phaseId&&!ids.has(unit.phaseId))ctx.addIssue({code:'custom',path:['configurations',i,'phaseId'],message:'Select an existing phase'});});
 const mediaIds=new Set<string>();(value.media||[]).forEach((media,i)=>{
  if(mediaIds.has(media.url))ctx.addIssue({code:'custom',path:['media',i,'url'],message:'Media must not be duplicated'});
  mediaIds.add(media.url);
  if(media.kind==='floor_plan'){
   if(!unitIds.has(media.configurationId))ctx.addIssue({code:'custom',path:['media',i,'configurationId'],message:'Select an existing configuration'});
   else if(media.exactCarpetArea!==undefined){
    const unit=unitById.get(media.configurationId)!;
    const bounds=projectCarpetAreaBounds(unit);
    const factor=bounds.unit==='sq_m'?10.7639104167:1;
    const minSqFt=bounds.start*factor,maxSqFt=bounds.end*factor;
    if(minSqFt>0&&maxSqFt>=minSqFt&&(media.exactCarpetArea<minSqFt-0.0001||media.exactCarpetArea>maxSqFt+0.0001)){
     ctx.addIssue({code:'custom',path:['media',i,'exactCarpetArea'],message:'Exact carpet area must be within the unit carpet area range'});
    }
   }
  }
  if(['phase_image','exemption_evidence'].includes(media.kind)&&!ids.has(media.phaseId))ctx.addIssue({code:'custom',path:['media',i,'phaseId'],message:'Select an existing phase'});
  if((isProjectPlanKind(media.kind)||isProjectApprovalDocumentKind(media.kind))&&media.phaseId&&!ids.has(media.phaseId))ctx.addIssue({code:'custom',path:['media',i,'phaseId'],message:'Select an existing phase'});
  if(media.kind!=='brochure'&&media.brochureReviewed)ctx.addIssue({code:'custom',path:['media',i,'brochureReviewed'],message:'Review is only applicable to brochures'});
  if(!isProjectApprovalDocumentKind(media.kind)&&(media.publicApproved||media.documentReviewed))ctx.addIssue({code:'custom',path:['media',i,'publicApproved'],message:'Public document approval is only applicable to approval documents'});
  if(isProjectApprovalDocumentKind(media.kind)&&media.publicApproved&&!media.documentReviewed)ctx.addIssue({code:'custom',path:['media',i,'documentReviewed'],message:'Review this document before marking it public'});
 });
 (value.constructionProgress||[]).forEach((tower,i)=>{
  if(tower.phaseId&&!ids.has(tower.phaseId))ctx.addIssue({code:'custom',path:['constructionProgress',i,'phaseId'],message:'Select an existing phase'});
  (tower.photoUrls||[]).forEach((photoUrl,j)=>{if(!mediaIds.has(photoUrl))ctx.addIssue({code:'custom',path:['constructionProgress',i,'photoUrls',j],message:'Construction photo must be uploaded to this project'});});
  (tower.updates||[]).forEach((update,u)=>{(update.photoUrls||[]).forEach((photoUrl,j)=>{if(!mediaIds.has(photoUrl))ctx.addIssue({code:'custom',path:['constructionProgress',i,'updates',u,'photoUrls',j],message:'Update photo must be uploaded to this project'});});});
 });
});
export type ProjectDraft=z.infer<typeof projectDraftSchema>;

/** Older projects recorded one area, sometimes in square metres. New ranges are always square feet. */
export function projectCarpetAreaBounds(unit:ProjectDraft['configurations'][number]){
 if(unit.startingCarpetArea!==undefined&&unit.endingCarpetArea!==undefined)return {start:unit.startingCarpetArea,end:unit.endingCarpetArea,unit:'sq_ft' as const};
 const value=unit.carpetArea||0;return {start:value,end:value,unit:unit.areaUnit||'sq_ft'};
}
export function projectCarpetAreaText(unit:ProjectDraft['configurations'][number]){
 const {start,end,unit:areaUnit}=projectCarpetAreaBounds(unit),format=(value:number)=>value.toLocaleString('en-IN',{maximumFractionDigits:20});
 if(start<=0||end<=0)return 'Area not recorded';
 return `${format(start)}${end===start?'':' – '+format(end)} ${areaUnit==='sq_m'?'sq. m.':'sq. ft.'}`;
}

/** Complete registration is a publication prerequisite, never a verification claim. */
export function projectPublicationIssues(project:ProjectDraft,privateEvidenceRequired=true):string[]{
 const issues:string[]=[];
 if(!project.name||!project.developerName)issues.push('Project name and developer name are required');
 if(!project.location.state||!project.location.city||!project.location.locality)issues.push('State, city and locality are required');
 if(!project.phases.length)issues.push('At least one project phase is required');
 for(const phase of project.phases){
  const evidence=(project.media||[]).some(media=>media.kind==='exemption_evidence'&&media.phaseId===phase.id);
  if(!phase.name||phase.registrationType==='unrecorded'||phase.registrationType==='registered'&&!phase.registrationNumber||phase.registrationType==='exempt'&&(!phase.exemptionReason||privateEvidenceRequired&&!evidence||phase.exemptionReviewed!==true))issues.push('Each phase requires a name and registration details or a reviewed exemption with evidence');
 }
 if(!project.configurations.length||project.configurations.some(unit=>{const area=projectCarpetAreaBounds(unit);return !unit.unitType||!unit.phaseId||area.start<=0||area.end<area.start||unit.minimumPrice<=0;}))issues.push('Each unit type needs a selected type, project phase, valid carpet area and starting price');
 return issues;
}
