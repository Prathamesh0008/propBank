/** Display-only grouping: never combines or mutates stored business records. */
export function mergeWorkspaceEntries<T extends Record<string,any>>(current:T[],incoming:T[]):T[]{
 const entries=new Map<string,{primary:T;references:Map<string,Record<string,any>>}>();
 const withoutReferences=(row:Record<string,any>)=>{const {references,...record}=row;return record;};
 const priority=(row:T)=>(row.source==='documents'?10:0)+(row.canManage?1:0);
 for(const row of [...current,...incoming]){
  const managed=typeof row.fileUrl==='string'?/^\/api\/media\/([a-f0-9-]{36})(?:#file\.pdf)?$/.exec(row.fileUrl):null;
  const key=row.fileKey||(managed?'media:'+managed[1]:row.fileUrl?'url:'+row.fileUrl:'record:'+row.id);
  const existing=entries.get(key),references=[withoutReferences(row),...(Array.isArray(row.references)?row.references.filter(ref=>ref.id!==row.id):[])];
  if(!existing){entries.set(key,{primary:row,references:new Map(references.map(ref=>[String(ref.id),withoutReferences(ref)]))});continue;}
  for(const ref of references)existing.references.set(String(ref.id),withoutReferences(ref));
  if(row.id===existing.primary.id||priority(row)>priority(existing.primary))existing.primary=row;
 }
 return [...entries.values()].map(({primary,references})=>({...primary,references:[...references.values()]}));
}
export function workspaceReferences(row:Record<string,any>):Record<string,any>[]{return [row,...(Array.isArray(row.references)?row.references.filter(ref=>ref.id!==row.id):[])];}

export function updateWorkspaceEntry<T extends Record<string,any>>(entries:T[],id:string,patch:Record<string,any>):T[]{return entries.map(entry=>({...entry,...(entry.id===id?patch:{}),references:workspaceReferences(entry).map(ref=>ref.id===id?{...ref,...patch}:ref)}));}
