/** Sortable keys are derived only from the public snapshot, never draft fields. */
export function projectSortKeys(id:string,project:{name:string;configurations:Array<{minimumPrice?:number}>}){
 const normalized=project.name.normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/[\u0000-\u001f\u007f]/g,'');
 const prices=project.configurations.map(c=>c.minimumPrice);
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(id)||!normalized||!prices.length||prices.some(price=>typeof price!=='number'||!Number.isFinite(price)||price<=0))throw new Error('Project has no valid sortable name or price');
 const bytes=new Uint8Array(8);new DataView(bytes.buffer).setFloat64(0,Math.min(...prices as number[]),false);
 const encoded=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
 return {projectSortName:normalized+'\u0000'+id,projectSortPrice:encoded+'\u0000'+id};
}
