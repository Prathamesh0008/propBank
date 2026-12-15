import {propertyCategory,structureUsesPlotArea,PROPERTY_CONFIGURATIONS} from './property-category';
export const BHK_OPTIONS=PROPERTY_CONFIGURATIONS.map((label,index)=>({label,value:index===4?'5+':String(index+1)}));
export function validBhk(value:unknown):string{return typeof value==='string'&&['1','2','3','4','5+'].includes(value)?value:'';}
export function matchesBhk(property:Record<string,unknown>,selection:string):boolean{
 if(!selection)return true;
 if((propertyCategory(property.propertyCategory)||propertyCategory(property.propertyType))!=='residential'||structureUsesPlotArea(property.structure))return false;
 const configuration=typeof property.configuration==='string'?property.configuration.trim():'';
 const match=/^(\d+)\s*(\+)?\s*bhk(\+)?$/i.exec(configuration);
 const bedrooms=configuration?(match?Number(match[1]):null):typeof property.bedrooms==='number'||typeof property.bedrooms==='string'&&/^\d+$/.test(property.bedrooms)?Number(property.bedrooms):null;
 if(bedrooms===null||!Number.isSafeInteger(bedrooms)||bedrooms<1)return false;
 return selection==='5+'?bedrooms>=5:!match?.[2]&&!match?.[3]&&bedrooms===Number(selection);
}
