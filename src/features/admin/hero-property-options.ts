export type HeroPropertyChoice={id:string;title?:string;city?:string;location?:string};
export type HeroPropertyOption={id:string;label:string};
export async function loadHeroPropertyOptions(fetchPage:(cursor:string)=>Promise<{properties?:HeroPropertyChoice[]|null;nextCursor?:string|null}>,maxPages=100):Promise<HeroPropertyOption[]>{
 const records=new Map<string,HeroPropertyChoice>(),seen=new Set<string>();let cursor='';
 for(let page=0;page<maxPages;page++){
  if(seen.has(cursor))throw Error('Could not load the complete property list. Please retry.');seen.add(cursor);
  const result=await fetchPage(cursor);if(!result||!('properties' in result)||!('nextCursor' in result)||result.properties!=null&&!Array.isArray(result.properties)||result.nextCursor!=null&&typeof result.nextCursor!=='string')throw Error('Could not load the complete property list. Please retry.');
  for(const row of result.properties||[]){if(typeof row?.id!=='string'||!row.id)throw Error('Could not load the complete property list. Please retry.');records.set(row.id,row);}
  if(!result.nextCursor){
   const rows=[...records.values()],counts=new Map<string,number>();for(const row of rows){const key=(row.title?.trim()||'Property').toLocaleLowerCase();counts.set(key,(counts.get(key)||0)+1);}
   const options=rows.map(row=>{const name=row.title?.trim()||'Property',duplicate=(counts.get(name.toLocaleLowerCase())||0)>1,place=row.city?.trim()||row.location?.trim();return {id:row.id,label:duplicate&&place?`${name} — ${place}`:name};});
   options.sort((a,b)=>a.label.localeCompare(b.label,undefined,{sensitivity:'base',numeric:true})||a.id.localeCompare(b.id));
   const labels=new Map<string,number>();for(const option of options){const key=option.label.toLocaleLowerCase();labels.set(key,(labels.get(key)||0)+1);}const indices=new Map<string,number>();
   for(const option of options){const key=option.label.toLocaleLowerCase();if((labels.get(key)||0)>1){const index=(indices.get(key)||0)+1;indices.set(key,index);option.label+=` (${index})`;}}
   return options.sort((a,b)=>a.label.localeCompare(b.label,undefined,{sensitivity:'base',numeric:true})||a.id.localeCompare(b.id));
  }
  cursor=result.nextCursor;
 }
 throw Error('Property list is too large to load completely. Please retry or contact support.');
}
