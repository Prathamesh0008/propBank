import {projectDraftSchema,projectPublicationIssues,type ProjectDraft} from './new-project-domain';
export type ProjectFormIssue={path:string;message:string;step:number};
const stepFor=(path:string)=>/exemptionEvidence|exemptionReviewed/.test(path)?5:path.startsWith('location')?1:path.startsWith('phases')||path.startsWith('constructionProgress')?2:path.startsWith('configurations')?3:path.startsWith('amenities')?4:path.startsWith('media')?5:0;
/** Drafts may be incomplete, but malformed editable values still need field feedback. */
export function projectDraftIssues(project:ProjectDraft):ProjectFormIssue[]{
 const parsed=projectDraftSchema.safeParse(project);
 return parsed.success?[]:parsed.error.issues.map(issue=>{const path=issue.path.join('.')||'name';return {path,message:issue.message,step:stepFor(path)};});
}
export function projectFormIssues(project:ProjectDraft,step?:number):ProjectFormIssue[]{
 const issues:ProjectFormIssue[]=projectDraftIssues(project),add=(path:string,message:string)=>issues.push({path,message,step:stepFor(path)});
 if(!project.name.trim())add('name','Enter a project name.');if(!project.developerName.trim())add('developerName','Enter a developer name.');
 if(project.category==='mixed_use'&&new Set(project.categories).size<2)add('categories','Choose at least two categories.');
 for(const key of ['state','city','locality'] as const)if(!project.location[key].trim())add('location.'+key,`Enter ${key}.`);
 if(!project.phases.length)add('phases','Add at least one phase.');
 project.phases.forEach((p,i)=>{if(!p.name.trim())add(`phases.${i}.name`,'Enter a phase name.');if(p.registrationType==='unrecorded')add(`phases.${i}.registrationType`,'Select registration or exemption.');if(p.registrationType==='registered'&&!p.registrationNumber.trim())add(`phases.${i}.registrationNumber`,'Enter the registration number.');if(p.registrationType==='exempt'){if(!p.exemptionReason.trim())add(`phases.${i}.exemptionReason`,'Enter the exemption reason.');if(!(project.media||[]).some(m=>m.kind==='exemption_evidence'&&m.phaseId===p.id))add(`phases.${i}.exemptionEvidence`,'Upload exemption evidence for this phase.');if(p.exemptionReviewed!==true)add(`phases.${i}.exemptionReviewed`,'Record Admin review of the exemption.');}});
 if(!project.configurations.length)add('configurations','Add at least one unit type.');
 project.configurations.forEach((c,i)=>{if(!project.categories.includes(c.category))add(`configurations.${i}.category`,'Choose a project category for this unit type.');if(!c.unitType.trim())add(`configurations.${i}.unitType`,'Select a unit type.');if(!project.phases.some(p=>p.id===c.phaseId))add(`configurations.${i}.phaseId`,'Choose a project phase.');const start=c.startingCarpetArea??c.carpetArea,end=c.endingCarpetArea??c.carpetArea;if(!Number.isFinite(start)||!start||start<=0)add(`configurations.${i}.startingCarpetArea`,'Enter a starting carpet area greater than 0.');if(!Number.isFinite(end)||!end||end<=0)add(`configurations.${i}.endingCarpetArea`,'Enter an ending carpet area.');else if(start&&end<start)add(`configurations.${i}.endingCarpetArea`,'Ending carpet area must be at least the starting area.');if(!Number.isFinite(c.minimumPrice)||c.minimumPrice<=0)add(`configurations.${i}.minimumPrice`,'Enter a positive starting price.');if(!Number.isFinite(c.maximumPrice)||c.maximumPrice<0||c.maximumPrice>0&&c.maximumPrice<c.minimumPrice)add(`configurations.${i}.maximumPrice`,'Maximum price must be at least the starting price.');});
 const media=project.media||[];
 if(media.filter(m=>m.kind==='cover').length!==1)add('media','Add exactly one cover image.');
 for(let i=0;i<media.length;i++)if(media[i].kind==='brochure'&&!media[i].brochureReviewed)add(`media.${i}.brochureReviewed`,'Review this brochure before publication.');
 return step===undefined?issues:issues.filter(issue=>issue.step===step);
}
export function projectPublishRequirements(project:ProjectDraft){return [...projectFormIssues(project).map(issue=>issue.message),...projectPublicationIssues(project),...((project.media||[]).filter(m=>m.kind==='cover').length===1?[]:['Add exactly one cover image.']),...((project.media||[]).some(m=>m.kind==='brochure'&&!m.brochureReviewed)?['Review each brochure.']:[])];}
