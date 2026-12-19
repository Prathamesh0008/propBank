import 'server-only';
import sharp from 'sharp';
import {PDFDocument} from 'pdf-lib';
import {requireUser} from '../auth';
import {requireAdmin} from '../permissions';
import {getDatabase} from '../firestore';
import {ApiError,jsonResponse} from '../http';
import {stageFile} from './media';
import {mediaId} from '../file-projection';
import {getR2Client} from '../r2';
import {GetObjectCommand} from '@aws-sdk/client-s3';
import {privateBucket} from './media';
import {publicProject} from './public-projects';

/** Uploads remain private and reconcilable; publication is deliberately disabled. */
export async function uploadProjectMedia(request:Request,id:string){
 const user=await requireUser(request);requireAdmin(user);
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(id))throw new ApiError(404,'Project not found');
 const project=await getDatabase().collection('new_projects').doc(id).get();if(!project.exists||!['draft','published'].includes(project.data()?.status))throw new ApiError(404,'Editable project not found');
 const reader=request.body?.getReader(),chunks:Uint8Array[]=[];let total=0;
 if(reader)for(;;){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>5*1024*1024+65536){await reader.cancel();throw new ApiError(413,'Choose a file up to 5 MB');}chunks.push(part.value);}
 let form:FormData;try{form=await new Request(request.url,{method:'POST',headers:request.headers,body:new Uint8Array(Buffer.concat(chunks))}).formData();}catch{throw new ApiError(400,'Choose a valid image or PDF');}
 const file=form.get('file');if(!(file instanceof File)||!file.size||file.size>5*1024*1024||!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type))throw new ApiError(400,'Choose a JPEG, PNG, WebP or PDF up to 5 MB');
 let bytes=Buffer.from(await file.arrayBuffer()),type=file.type;
 if(type==='application/pdf'){try{if(!/^%PDF-(?:1\.[0-7]|2\.0)(?:\r?\n|\r)/.test(bytes.subarray(0,16).toString('latin1'))||!/%%EOF\s*$/.test(bytes.subarray(Math.max(0,bytes.length-1024)).toString('latin1')))throw Error();const pdf=await PDFDocument.load(bytes,{throwOnInvalidObject:true,updateMetadata:false});if(pdf.getPageCount()<1||pdf.getPageCount()>500)throw Error();}catch{throw new ApiError(400,'Invalid or unsupported PDF file');}}
 else {try{const image=sharp(bytes,{limitInputPixels:24000000}),metadata=await image.metadata();if(metadata.format!==({'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'} as Record<string,string>)[type]||(metadata.pages||1)>1)throw Error();bytes=await image.rotate().webp({quality:90}).toBuffer();type='image/webp';if(bytes.length>5*1024*1024)throw Error();}catch{throw new ApiError(400,'Invalid image content');}}
 const url=await stageFile(bytes,type,type==='application/pdf'?'project-brochure.pdf':'project-image.webp',user);
 await getDatabase().collection('storage_objects').doc(mediaId(url)!).update({projectMediaProjectId:id});
 return jsonResponse({success:true,url,type});
}

/** Only a published snapshot may authorize anonymous access to its own assets. */
export async function deliverProjectMedia(_request:Request,id:string,assetId:string){
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(id)||!/^[a-f0-9-]{36}$/.test(assetId))throw new ApiError(404,'Media unavailable');
 const db=getDatabase(),project=(await db.collection('new_projects').doc(id).get()).data();
 if(!project||!project.publishedSnapshot||!publicProject(id,project))throw new ApiError(404,'Media unavailable');
 const item=(project.publishedSnapshot.media||[]).find((m:{url:string})=>mediaId(m.url)===assetId);
 if(!item||item.kind==='exemption_evidence'||item.kind==='brochure'&&item.brochureReviewed!==true)throw new ApiError(404,'Media unavailable');
 const asset=(await db.collection('storage_objects').doc(assetId).get()).data();
 if(!asset||asset.projectMediaProjectId!==id||asset.status!=='attached'||asset.bucket!==privateBucket()||asset.key!==`managed/${assetId}`||!Array.isArray(asset.bindings)||!asset.bindings.length||asset.bindings.some((b:{collection:string;id:string;field:string})=>b.collection!=='new_projects'||b.id!==id||b.field!=='projectMedia')||item.kind==='brochure'&&asset.contentType!=='application/pdf'||item.kind!=='brochure'&&asset.contentType!=='image/webp')throw new ApiError(404,'Media unavailable');
 const object=await getR2Client().send(new GetObjectCommand({Bucket:asset.bucket,Key:asset.key}),{abortSignal:AbortSignal.timeout(30000)}),chunks:Buffer[]=[];let size=0;
 if(!object.Body)throw new ApiError(404,'Media unavailable');for await(const chunk of object.Body as AsyncIterable<Uint8Array>){const bytes=Buffer.from(chunk);size+=bytes.length;if(size>5*1024*1024)throw new ApiError(413,'Media unavailable');chunks.push(bytes);}
 return new Response(new Uint8Array(Buffer.concat(chunks)),{headers:{'Content-Type':asset.contentType,'Content-Disposition':item.kind==='brochure'?'attachment; filename="project-brochure.pdf"':'inline; filename="project-image.webp"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'"}});
}
