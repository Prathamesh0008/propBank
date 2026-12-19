export const emptyProjectSearch={q:'',location:'',name:'',developer:'',category:'',unit:'',bhk:'',status:'',min:'',max:'',minArea:'',maxArea:'',possessionBefore:'',sort:'reference'};
export type ProjectSearchFields=typeof emptyProjectSearch;
export function readProjectSearch(params:URLSearchParams):ProjectSearchFields{return Object.fromEntries(Object.entries(emptyProjectSearch).map(([key,value])=>[key,params.get(key)??value])) as ProjectSearchFields;}
export function projectSearchParams(fields:ProjectSearchFields,page=1,cursor=''){const params=new URLSearchParams();for(const [key,value] of Object.entries(fields))if(value)params.set(key,value);if(page>1)params.set('page',String(page));if(cursor)params.set('cursor',cursor);return params;}

export function projectCursorHistory(fields:ProjectSearchFields,params:URLSearchParams,saved:unknown):string[]{
 const key=projectSearchParams(fields).toString(),state=saved as {key?:unknown;cursors?:unknown}|null;
 const cursors=state?.key===key&&Array.isArray(state.cursors)&&state.cursors.length<=1000&&state.cursors.every(v=>typeof v==='string'&&v.length<=1500)?[...state.cursors] as string[]:[''];
 const page=Number(params.get('page')||1);
 if(Number.isInteger(page)&&page>=1&&page<=1000)cursors[page-1]=params.get('cursor')||'';
 return cursors;
}
export function previousProjectPage(page:number,cursorMode:boolean,cursors:string[]){
 const previous=Math.max(1,page-1),cursor=cursors[previous-1];
 return {page:cursorMode&&cursor===undefined?1:previous,cursor:cursor||''};
}
