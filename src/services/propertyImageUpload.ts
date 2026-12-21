import {apiFetch} from '@/lib/api-client';
import {propertyImageUploadIssue} from '@/lib/property-image-upload';

async function result(response:Response){
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data?.success)throw new Error(data?.message||'Image upload failed. Please retry.');
  return data;
}
/** Only metadata crosses the application API; never forward Firebase headers to R2. */
export async function uploadPropertyImage(file:File,options:{propertyId?:string;internal?:boolean}={}){
  const issue=propertyImageUploadIssue(file.type,file.size);if(issue)throw new Error(issue);
  const intent=await result(await apiFetch('/api/upload/property-image',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({filename:file.name,contentType:file.type,size:file.size,propertyId:options.propertyId||'',internal:options.internal===true})}));
  let sent:Response;
  try{sent=await fetch(intent.uploadUrl,{method:'PUT',body:file,headers:intent.headers,credentials:'omit',redirect:'error'});}
  catch{throw new Error('Image upload could not reach storage. Please retry.');}
  if(!sent.ok)throw new Error('Image upload did not complete. Please retry.');
  const completed=await result(await apiFetch('/api/upload/property-image',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:intent.id})}));
  return completed.url as string;
}
