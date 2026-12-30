import 'server-only';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {S3Client,GetObjectCommand,HeadObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import {propertyImageUploadIssue,PROPERTY_IMAGE_MAX_BYTES} from '@/lib/property-image-upload';
import {requireUser,type AuthenticatedUser} from '../auth';
import {requireOwnerOrAdmin,isTenantSubmittedPropertyManager} from '../permissions';
import {ApiError,jsonResponse} from '../http';
import {getDatabase} from '../firestore';
import {getR2Client,getR2Configuration} from '../r2';
import {readObject} from './domain-contracts';
import {MEDIA_COLLECTION,privateBucket,fileUrl} from './media';

const lifetime=300;
export function propertyImageSigningClient(){
  const config=getR2Configuration();
  // The browser supplies the body later. Do not sign the SDK's default checksum
  // of an empty body. Actual bytes are validated during completion instead.
  return new S3Client({region:'auto',endpoint:`https://${config.accountId}.r2.cloudflarestorage.com`,credentials:{accessKeyId:config.accessKeyId,secretAccessKey:config.secretAccessKey},requestChecksumCalculation:'WHEN_REQUIRED'});
}
const validId=(id:unknown):id is string=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id);
async function authorizeProperty(user:AuthenticatedUser,id:string,tx?:FirebaseFirestore.Transaction){
  if(!id)return; // Before creation: uploader-scoped; existing media bindings assign the first property atomically.
  if(!validId(id))throw new ApiError(400,'Invalid property reference');
  const ref=getDatabase().collection('properties').doc(id),snapshot=tx?await tx.get(ref):await ref.get();
  if(!snapshot.exists)throw new ApiError(404,'Property not found');
  if(!isTenantSubmittedPropertyManager(user,snapshot.data()||{}))requireOwnerOrAdmin(user,snapshot.data()||{});
}
function allowedOrigins(){
  const configured=process.env.PROPERTY_IMAGE_UPLOAD_ORIGINS||'https://prop-bank.vercel.app';
  const origins=configured.split(',').map(v=>v.trim()).filter(Boolean);
  if(process.env.NODE_ENV!=='production')origins.push('http://localhost:8080');
  for(const origin of origins){let url:URL;try{url=new URL(origin);}catch{throw new ApiError(503,'Image upload origins need configuration');}if(url.origin!==origin||url.protocol!=='https:'&&!(process.env.NODE_ENV!=='production'&&url.hostname==='localhost'))throw new ApiError(503,'Image upload origins need configuration');}
  return origins;
}
function checkUploadOrigin(request:Request){
  const origin=request.headers.get('origin'),allowed=allowedOrigins();
  if(!origin||!allowed.includes(origin))throw new ApiError(403,'Image upload origin is not permitted');
  // Bucket CORS is deployment configuration, enforced by R2/browser preflight.
  // Upload requests must not require bucket-administration credentials.
}
export async function startPropertyImageUpload(request:Request){
  const user=await requireUser(request),body=await readObject(request,4096);
  if(Object.keys(body).some(key=>!['filename','contentType','size','propertyId','internal'].includes(key)))throw new ApiError(400,'Invalid image upload fields');
  const issue=propertyImageUploadIssue(body.contentType,body.size);if(issue)throw new ApiError(400,issue);
  if(typeof body.filename!=='string'||body.filename.length>250||typeof body.internal!=='boolean'||typeof body.propertyId!=='string')throw new ApiError(400,'Invalid image upload details');
  const propertyId=body.propertyId;
  await authorizeProperty(user,propertyId);
  const bucket=privateBucket();checkUploadOrigin(request);
  const db=getDatabase(),ref=db.collection(MEDIA_COLLECTION).doc(randomUUID()),quota=db.collection('property_image_upload_limits').doc(user.uid),now=Date.now();
  const record={id:ref.id,bucket,key:`managed/${ref.id}`,uploadedBy:user.uid,propertyId:body.propertyId,filename:body.filename.replace(/[^a-zA-Z0-9_. -]/g,'_').slice(0,150)||'image',contentType:body.contentType,size:body.size,privateOnly:body.internal,status:'uploading',bindings:[],directUploadExpiresAt:now+lifetime*1000,createdAt:new Date(now),updatedAt:new Date(now)};
  const headers={'Content-Type':String(body.contentType),'Cache-Control':'private, no-store','If-None-Match':'*'};
  // Signed length is supplied automatically by browser fetch for a File body. A signed
  // create-only condition prevents replacement after content verification/attachment.
  const uploadUrl=await getSignedUrl(propertyImageSigningClient(),new PutObjectCommand({Bucket:bucket,Key:record.key,ContentType:String(body.contentType),ContentLength:Number(body.size),CacheControl:headers['Cache-Control'],IfNoneMatch:'*'}),{expiresIn:lifetime,signableHeaders:new Set(['content-type','content-length','cache-control','if-none-match'])});
  await db.runTransaction(async tx=>{
    const previous=(await tx.get(quota)).data()||{};
    await authorizeProperty(user,propertyId,tx);
    const hour=Math.floor(now/3600000),day=Math.floor(now/86400000),hourCount=previous.hour===hour?Number(previous.hourCount)||0:0,dayCount=previous.day===day?Number(previous.dayCount)||0:0;
    if(hourCount>=30||dayCount>=100)throw new ApiError(429,'Image upload limit reached. Please try again later.');
    tx.set(quota,{hour,day,hourCount:hourCount+1,dayCount:dayCount+1});tx.create(ref,record);
  });
  return jsonResponse({success:true,id:ref.id,uploadUrl,headers,expiresIn:lifetime});
}
export async function completePropertyImageUpload(request:Request){
  const user=await requireUser(request),body=await readObject(request,1024);
  if(Object.keys(body).length!==1||!validId(body.id))throw new ApiError(400,'Invalid upload reference');
  const db=getDatabase(),ref=db.collection(MEDIA_COLLECTION).doc(body.id),data=(await ref.get()).data();
  if(!data||data.uploadedBy!==user.uid||!data.directUploadExpiresAt)throw new ApiError(403,'Image upload access required');
  await authorizeProperty(user,String(data.propertyId||''));
  if(data.bucket!==privateBucket()||data.key!==`managed/${body.id}`)throw new ApiError(409,'Image upload location is invalid');
  if(['pending','attached'].includes(data.status))return jsonResponse({success:true,url:fileUrl(body.id)});
  if(data.status!=='uploading'||Date.now()>Number(data.directUploadExpiresAt)+60000)throw new ApiError(409,'Image upload expired. Please upload the image again.');
  const client=getR2Client(),object={Bucket:data.bucket,Key:data.key};
  let head;try{head=await client.send(new HeadObjectCommand(object),{abortSignal:AbortSignal.timeout(10000)});}catch{throw new ApiError(409,'Image upload is not available yet. Please retry.');}
  if(head.ContentLength!==data.size||head.ContentType!==data.contentType||!head.ETag)throw new ApiError(400,'Uploaded image size or type does not match');
  const uploaded=await client.send(new GetObjectCommand({...object,IfMatch:head.ETag}),{abortSignal:AbortSignal.timeout(30000)});
  if(!uploaded.Body)throw new ApiError(400,'Image content is missing');
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of uploaded.Body as AsyncIterable<Uint8Array>){size+=chunk.byteLength;if(size>PROPERTY_IMAGE_MAX_BYTES||size>data.size)throw new ApiError(400,'Uploaded image is too large');chunks.push(Buffer.from(chunk));}
  if(size!==data.size)throw new ApiError(400,'Uploaded image is incomplete');
  try{const image=sharp(Buffer.concat(chunks),{limitInputPixels:40000000}),metadata=await image.metadata();if(metadata.format!==({'image/jpeg':'jpeg','image/png':'png','image/gif':'gif','image/webp':'webp'} as Record<string,string>)[data.contentType])throw Error();await image.stats();}catch{throw new ApiError(400,'Image content must match its type and contain a valid image (maximum 40 megapixels)');}
  await db.runTransaction(async tx=>{
    const fresh=(await tx.get(ref)).data();await authorizeProperty(user,String(data.propertyId||''),tx);
    if(!fresh||fresh.uploadedBy!==user.uid||fresh.key!==data.key||fresh.size!==data.size||fresh.contentType!==data.contentType||!['uploading','pending','attached'].includes(fresh.status))throw new ApiError(409,'Image upload state changed');
    if(fresh.status==='uploading')tx.update(ref,{status:'pending',updatedAt:new Date()});
  });
  return jsonResponse({success:true,url:fileUrl(body.id)});
}
