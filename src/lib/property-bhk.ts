import {propertyCategory,structureUsesPlotArea,PROPERTY_CONFIGURATIONS} from './property-category';
export const BHK_OPTIONS=PROPERTY_CONFIGURATIONS.map((label,index)=>({label,value:index===4?'5+':String(index+1)}));
const BHK_ORDER = ['1','2','3','4','5+'] as const;
export function validBhk(value:unknown):string{return typeof value==='string'&&BHK_ORDER.includes(value as typeof BHK_ORDER[number])?value:'';}
export function parseBhkSelections(value:unknown):string[]{
 const raw=Array.isArray(value)?value:typeof value==='string'?value.split(','):[];
 const selected=new Set(raw.map(item=>validBhk(typeof item==='string'?item.trim():item)).filter(Boolean));
 return BHK_ORDER.filter(option=>selected.has(option));
}
export function serializeBhkSelections(values:readonly string[]):string{
 return parseBhkSelections(values).join(',');
}
export function formatBhkSelectionLabel(selection:string):string{
 const values=parseBhkSelections(selection);
 if(!values.length)return 'Any BHK';
 if(values.length<=2)return values.map(v=>v+' BHK').join(', ');
 return `${values.length} BHK selected`;
}
export function matchesBhk(property:Record<string,unknown>,selection:string|readonly string[]):boolean{
 if(selection===''||(Array.isArray(selection)&&!selection.length))return true;
 const selections=parseBhkSelections(selection);
 if(!selections.length)return false;
 if((propertyCategory(property.propertyCategory)||propertyCategory(property.propertyType))!=='residential'||structureUsesPlotArea(property.structure))return false;
 const configuration=typeof property.configuration==='string'?property.configuration.trim():'';
 const match=/^(\d+)\s*(\+)?\s*bhk(\+)?$/i.exec(configuration);
 const bedrooms=configuration?(match?Number(match[1]):null):typeof property.bedrooms==='number'||typeof property.bedrooms==='string'&&/^\d+$/.test(property.bedrooms)?Number(property.bedrooms):null;
 if(bedrooms===null||!Number.isSafeInteger(bedrooms)||bedrooms<1)return false;
 return selections.some(target=>target==='5+'?bedrooms>=5:!match?.[2]&&!match?.[3]&&bedrooms===Number(target));
}
