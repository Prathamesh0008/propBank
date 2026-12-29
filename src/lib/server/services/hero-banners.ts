import 'server-only';
import sharp from 'sharp';
import {requireUser} from '../auth';
import {requireAdmin} from '../permissions';
import {getDatabase} from '../firestore';
import {ApiError,jsonResponse} from '../http';
import {readObject} from './domain-contracts';
import {stageFile,prepareMediaBindings,privateBucket} from './media';
import {mediaId,legacyFileUrl} from '../file-projection';
import {publicListing} from '@/lib/listing-policy';
import {publicPropertyTitle} from '@/lib/public-property-location';
import {publicPropertyResponse} from './contracts';
import {HERO_DEFAULT_IMAGES,type HeroSlide} from '@/lib/hero-banners';
const CONFIG='homepage_hero';
const config=()=>getDatabase().collection('siteSettings').doc(CONFIG);
const main=()=>getDatabase().collection('siteSettings').doc('main_settings');
const validId=(id:unknown):id is string=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);
async function admin(request:Request){const user=await requireUser(request);requireAdmin(user);return user;}
function defaults(settings:FirebaseFirestore.DocumentData={}) : HeroSlide[]{
 const images=Array.isArray(settings.bannerImages)&&settings.bannerImages.length?settings.bannerImages.map((image:string,index:number)=>mediaId(image)?image:legacyFileUrl('siteSettings','main_settings','bannerImages',index)):HERO_DEFAULT_IMAGES.map(image=>image.src);
 return images.map((imageUrl:string,index:number)=>({id:'original-'+index,imageUrl,propertyId:'',active:true,imageVersion:1,order:index}));
}
export async function heroConfiguration(request:Request,management=false){
 if(management)await admin(request);
 const snapshot=await config().get(),data=snapshot.data();
 if(management){const original=await main().get();const slides=await Promise.all(((data?.slides||defaults(original.data())) as HeroSlide[]).map(async slide=>{if(!slide.propertyId)return slide;const property=(await getDatabase().collection('properties').doc(slide.propertyId).get()).data();return {...slide,propertyLabel:property?publicPropertyTitle(property)+(property.city?' — '+String(property.city):''):'Property unavailable — choose another'};}));return jsonResponse({success:true,version:data?.version||0,slides});}
 if(!data||!data.slides?.length)return jsonResponse({success:true,configured:false,slides:[]},200,'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
 const slides=[],active=((data.slides||[]) as HeroSlide[]).filter(slide=>slide.active);
 const propertyIds=[...new Set(active.map(slide=>slide.propertyId).filter(Boolean))];
 const properties=new Map(await Promise.all(propertyIds.map(async id=>[id,(await getDatabase().collection('properties').doc(id).get()).data()] as const)));
 for(const slide of active){
  if(!slide.active)continue;
  const property=properties.get(slide.propertyId);
  const eligible=property&&publicListing(property);
  if(slide.propertyImage===true){const cover=eligible?publicPropertyResponse({...property,id:slide.propertyId}).images?.[0]:undefined;if(!cover||cover!==slide.imageUrl)continue;}
  const original=HERO_DEFAULT_IMAGES.find(image=>image.src===slide.imageUrl);
  slides.push({id:slide.id,imageUrl:slide.imageUrl,title:eligible?publicPropertyTitle(property):'Featured property architecture',href:eligible?'/property/'+encodeURIComponent(slide.propertyId):'',...(original?{desktop:original.desktop,mobile:original.mobile}:{})});
 }
 return jsonResponse({success:true,configured:true,slides},200,'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
}
export async function uploadHeroImage(request:Request){
 const user=await admin(request);
 // Bound the multipart body before parsing or decoding it.
 const reader=request.body?.getReader(),chunks:Uint8Array[]=[];let size=0;
 if(reader)for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>4*1024*1024+65536){await reader.cancel();throw new ApiError(413,'Choose an image up to 4 MB');}chunks.push(part.value);}
 let form:FormData;try{form=await new Request(request.url,{method:'POST',headers:request.headers,body:new Uint8Array(Buffer.concat(chunks))}).formData();}catch{throw new ApiError(400,'Choose an image');}
 const file=form.get('image');if(!(file instanceof File)||!file.size||file.size>4*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new ApiError(400,'Choose a JPEG, PNG or WebP image up to 4 MB');
 let bytes:Buffer;try{const input=Buffer.from(await file.arrayBuffer()),metadata=await sharp(input,{limitInputPixels:24000000}).metadata();if(metadata.format!==({'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'} as Record<string,string>)[file.type]||(metadata.pages||1)>1)throw Error();bytes=await sharp(input,{limitInputPixels:24000000}).rotate().webp({quality:90}).toBuffer();if(bytes.length>4*1024*1024)throw Error();}catch{throw new ApiError(400,'Image content must be a valid single-frame JPEG, PNG or WebP (maximum 24 megapixels)');}
 const url=await stageFile(bytes,'image/webp','hero.webp',user,'',true);
 await getDatabase().collection('storage_objects').doc(mediaId(url)!).update({heroBanner:true});
 return jsonResponse({success:true,imageUrl:url});
}
export async function saveHeroConfiguration(request:Request){
 const user=await admin(request),input=await readObject(request,64*1024);
 const version=input.version,submitted=input.slides;
 if(typeof version!=='number'||!Number.isSafeInteger(version)||version<0||!Array.isArray(submitted)||submitted.length>12)throw new ApiError(400,'Refresh the banners and submit at most 12 slides');
 const ids=new Set<string>();
 for(const slide of submitted){if(!slide||!validId(slide.id)||ids.has(slide.id)||typeof slide.imageUrl!=='string'||slide.imageUrl.length>2048||typeof slide.active!=='boolean'||typeof slide.propertyId!=='string'||slide.propertyId&&!validId(slide.propertyId))throw new ApiError(400,'Check each banner image and property');ids.add(slide.id);}
 await getDatabase().runTransaction(async tx=>{
  const [before,original]=await Promise.all([tx.get(config()),tx.get(main())]);const previous=before.data()||{};
  if((previous.version||0)!==version)throw new ApiError(409,'Hero banners changed. Reload before saving; your draft has not been published.');
  const preserved=[...defaults(original.data()),...(previous.slides||[])] as HeroSlide[];
  const slides:HeroSlide[]=[];
  for(let order=0;order<submitted.length;order++){
   const slide=submitted[order],old=(previous.slides||[]).find((row:HeroSlide)=>row.id===slide.id),id=mediaId(slide.imageUrl);
   const property=slide.propertyId?(await tx.get(getDatabase().collection('properties').doc(slide.propertyId))).data():null;
   if(slide.propertyId&&(!property||!publicListing(property)))throw new ApiError(400,'Choose an approved, publicly available property');
   const propertyImage=slide.propertyImage===true;
   if(propertyImage){const cover=property?publicPropertyResponse({...property,id:slide.propertyId}).images?.[0]:undefined;if(!cover||cover!==slide.imageUrl)throw new ApiError(400,'Choose an available public cover image from the selected property');}
   else if(id){const asset=(await tx.get(getDatabase().collection('storage_objects').doc(id))).data();
    if(!asset||!['pending','attached'].includes(asset.status)||asset.privateOnly===true||asset.propertyId||asset.bucket!==privateBucket()||asset.key!=='managed/'+id||asset.contentType!=='image/webp'&&!preserved.some(row=>row.imageUrl===slide.imageUrl)||!asset.heroBanner&&!preserved.some(row=>row.imageUrl===slide.imageUrl)||(asset.bindings||[]).some((b:{collection:string;field:string})=>b.collection!=='siteSettings'||b.field!=='bannerImages'))throw new ApiError(400,'Upload a dedicated Hero image; private property files cannot be used');
   }else if(!preserved.some(row=>row.imageUrl===slide.imageUrl))throw new ApiError(400,'Upload the image before saving');
   slides.push({...(propertyImage?{propertyImage:true}:{}),id:slide.id,imageUrl:slide.imageUrl,propertyId:slide.propertyId,active:slide.active,order,updatedAt:new Date().toISOString(),updatedBy:user.uid,imageVersion:old?(old.imageVersion||1)+(old.imageUrl!==slide.imageUrl?1:0):1});
  }
  const next={slides,bannerImages:slides.filter(slide=>!slide.propertyImage).map(slide=>slide.imageUrl).filter(url=>!!mediaId(url)),version:version+1,updatedAt:new Date(),updatedBy:user.uid};
  const bind=await prepareMediaBindings(tx,user,'siteSettings',CONFIG,'',next,previous);bind();tx.set(config(),next);
 });
 return heroConfiguration(request,true);
}
