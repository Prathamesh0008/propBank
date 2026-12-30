import {compatibleProjectUnit,type ProjectDraft} from './new-project-domain';

export function changeProjectUnitCategory(unit:ProjectDraft['configurations'][number],category:ProjectDraft['categories'][number]){
 return {...unit,category,unitType:compatibleProjectUnit(category,unit.unitType)?unit.unitType:''};
}

export function projectCategoryRemovalIssue(project:ProjectDraft,category:ProjectDraft['categories'][number]){
 if(project.configurations.some(unit=>unit.category===category))return 'Reassign or remove this category’s unit types before removing the category.';
 if(project.category==='mixed_use'&&project.categories.length<=2)return 'Mixed-use projects need at least two categories.';
 return '';
}

/** Merge an upload into the latest draft, never the draft captured before the request. */
export function appendProjectMedia(current:ProjectDraft,media:NonNullable<ProjectDraft['media']>[number]):ProjectDraft{
 if(media.configurationId&&!current.configurations.some(c=>c.id===media.configurationId)||media.phaseId&&!current.phases.some(p=>p.id===media.phaseId))return current;
 if(current.media?.some(item=>item.url===media.url))return current;
 return {...current,phases:media.kind==='exemption_evidence'?current.phases.map(p=>p.id===media.phaseId?{...p,exemptionReviewed:false}:p):current.phases,media:[...(current.media||[]),media]};
}

export function replaceProjectMediaItem(current:ProjectDraft,oldUrl:string,replacement:NonNullable<ProjectDraft['media']>[number]):ProjectDraft{
 if(replacement.configurationId&&!current.configurations.some(c=>c.id===replacement.configurationId)||replacement.phaseId&&!current.phases.some(p=>p.id===replacement.phaseId))return current;
 const index=(current.media||[]).findIndex(item=>item.url===oldUrl);
 if(index<0)return appendProjectMedia(current,replacement);
 const next=[...(current.media||[])];
 next[index]=replacement;
 return {...current,media:next};
}

export function reorderProjectMedia(current:ProjectDraft,url:string,direction:-1|1,scope?:(item:NonNullable<ProjectDraft['media']>[number])=>boolean):ProjectDraft{
 const media=[...(current.media||[])];
 const index=media.findIndex(item=>item.url===url);
 if(index<0)return current;
 let target=index+direction;
 while(target>=0&&target<media.length&&scope&&!scope(media[target]))target+=direction;
 if(target<0||target>=media.length)return current;
 [media[index],media[target]]=[media[target],media[index]];
 return {...current,media};
}
