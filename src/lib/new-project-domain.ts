import {z} from 'zod';
import {PROPERTY_CONFIGURATIONS} from './property-category';

export const PROJECT_UNIT_TYPES = {
 residential:['1 RK',...PROPERTY_CONFIGURATIONS,'Studio','Villa','Penthouse'],
 commercial:['Office Space','Office','Retail Shop','Shop','Showroom'],
 industrial:['Warehouse','Industrial Unit','Industrial Shed'],
} as const;
export function compatibleProjectUnit(category:keyof typeof PROJECT_UNIT_TYPES,unit:string){return !unit||category==='residential'&&/^(?:[1-9]|1[0-9]|20)\sBHK$/.test(unit)||(PROJECT_UNIT_TYPES[category] as readonly string[]).includes(unit);}

/** Explicit project-only fields: contact details and private documents are never accepted. */
const name=z.string().trim().max(160);
const short=z.string().trim().max(500);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value,'Invalid date');
const optionalDate=z.union([date,z.literal('')]);
export const projectCategory=z.enum(['residential','commercial','industrial']);
const phase=z.object({id:name,name,registrationType:z.enum(['registered','exempt','unrecorded']),registrationNumber:short,exemptionReason:short,exemptionReviewed:z.boolean().optional(),constructionStatus:z.enum(['planned','under_construction','ready']),possessionDate:optionalDate,towers:z.number().int().min(0).max(1000),floors:z.number().int().min(0).max(300),units:z.number().int().min(0).max(100000)}).strict();
const configuration=z.object({id:name,category:projectCategory,unitType:name,carpetArea:z.number().nonnegative().max(10000000),areaUnit:z.enum(['sq_ft','sq_m']),minimumPrice:z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),maximumPrice:z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),availability:z.enum(['available','limited','unavailable']),phaseId:name}).strict().superRefine((value,ctx)=>{if(value.maximumPrice&&value.maximumPrice<value.minimumPrice)ctx.addIssue({code:'custom',path:['maximumPrice'],message:'Maximum price must be at least the starting price'});});
const projectMedia=z.object({url:z.string().regex(/^\/api\/media\/[a-f0-9-]{36}(?:#file\.pdf)?$/),kind:z.enum(['cover','gallery','floor_plan','phase_image','brochure','exemption_evidence']),configurationId:name,phaseId:name,brochureReviewed:z.boolean()}).strict();
export const projectDraftSchema=z.object({name,developerName:name,category:z.enum(['residential','commercial','industrial','mixed_use']),categories:z.array(projectCategory).max(3),constructionStatus:z.enum(['planned','under_construction','ready']),description:z.string().trim().max(5000),location:z.object({state:name,city:name,locality:name,address:short,pincode:z.string().trim().max(12),mapUrl:z.string().trim().max(2048)}).strict(),phases:z.array(phase).max(50),configurations:z.array(configuration).max(200),amenities:z.array(name).max(100),media:z.array(projectMedia).max(50).optional()}).strict().superRefine((value,ctx)=>{
 const categories=new Set(value.categories),ids=new Set<string>();
 if(categories.size!==value.categories.length)ctx.addIssue({code:'custom',path:['categories'],message:'Categories must be unique'});
 if(value.category!=='mixed_use'&&(categories.size!==1||!categories.has(value.category)))ctx.addIssue({code:'custom',path:['categories'],message:'Categories must match the project category'});
 if(value.category==='mixed_use'&&categories.size<2)ctx.addIssue({code:'custom',path:['categories'],message:'Mixed-use projects require at least two categories'});
 value.phases.forEach((p,i)=>{if(!p.id||ids.has(p.id))ctx.addIssue({code:'custom',path:['phases',i,'id'],message:'Phase reference must be unique'});ids.add(p.id);});
 const unitIds=new Set<string>();value.configurations.forEach((unit,i)=>{if(!unit.id||unitIds.has(unit.id))ctx.addIssue({code:'custom',path:['configurations',i,'id'],message:'Configuration reference must be unique'});unitIds.add(unit.id);if(!compatibleProjectUnit(unit.category,unit.unitType))ctx.addIssue({code:'custom',path:['configurations',i,'unitType'],message:'Choose a unit type valid for this category'});if(!categories.has(unit.category))ctx.addIssue({code:'custom',path:['configurations',i,'category'],message:'Configuration category must belong to the project'});if(unit.phaseId&&!ids.has(unit.phaseId))ctx.addIssue({code:'custom',path:['configurations',i,'phaseId'],message:'Select an existing phase'});});
 const mediaIds=new Set<string>();(value.media||[]).forEach((media,i)=>{if(mediaIds.has(media.url))ctx.addIssue({code:'custom',path:['media',i,'url'],message:'Media must not be duplicated'});mediaIds.add(media.url);if(media.kind==='floor_plan'&&!unitIds.has(media.configurationId))ctx.addIssue({code:'custom',path:['media',i,'configurationId'],message:'Select an existing configuration'});if(['phase_image','exemption_evidence'].includes(media.kind)&&!ids.has(media.phaseId))ctx.addIssue({code:'custom',path:['media',i,'phaseId'],message:'Select an existing phase'});if(media.kind!=='brochure'&&media.brochureReviewed)ctx.addIssue({code:'custom',path:['media',i,'brochureReviewed'],message:'Review is only applicable to brochures'});});
});
export type ProjectDraft=z.infer<typeof projectDraftSchema>;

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
 if(!project.configurations.length||project.configurations.some(unit=>!unit.unitType||!unit.phaseId||unit.carpetArea<=0||unit.minimumPrice<=0))issues.push('Each unit type needs a selected type, project phase, carpet area and starting price');
 return issues;
}
