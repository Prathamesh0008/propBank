const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const {isolated,users,properties,request,route,context}=require('./fixtures/native-server.cjs');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVQImWP4DwYMEAoAU7oL9W/sIDEAAAAASUVORK5CYII=','base64');
const origin='https://prop-bank.vercel.app';
function setup(){
 const storage=new Map(),signed=[],calls=[];
 class Command{constructor(input){this.input=input;}}
 class GetBucketCorsCommand extends Command{};class GetObjectCommand extends Command{};class HeadObjectCommand extends Command{};class PutObjectCommand extends Command{};class DeleteObjectCommand extends Command{};
 let rules=[{AllowedOrigins:[origin],AllowedMethods:['PUT'],AllowedHeaders:['Content-Type','Cache-Control','If-None-Match']}];
 class S3Client{constructor(config){this.config=config;}async send(command){calls.push(command);if(command instanceof GetBucketCorsCommand)return {CORSRules:rules};const key=command.input.Bucket+'/'+command.input.Key;if(command instanceof DeleteObjectCommand){storage.delete(key);return {};}
   const data=storage.get(key);if(!data)throw Error('NotFound');if(command instanceof HeadObjectCommand)return {ContentLength:data.bytes.length,ContentType:data.type,ETag:'object-etag'};if(command instanceof GetObjectCommand)return {Body:[data.bytes]};throw Error('Unexpected storage operation');}}
 const app=isolated({users,properties:{P:properties.P,Q:{...properties.P,id:'Q',ownerUID:'other'}}},{modules:{'@aws-sdk/client-s3':{S3Client,GetBucketCorsCommand,GetObjectCommand,HeadObjectCommand,PutObjectCommand,DeleteObjectCommand},'@aws-sdk/s3-request-presigner':{getSignedUrl:async(client,command,options)=>{signed.push({client,command,options});return 'https://example.r2.cloudflarestorage.com/private/one?short-lived=signature';}}}});
 app.env.TEST_STRICT_TRANSACTIONS='1';app.env.NODE_ENV='production';
 const api=route(app,'upload/property-image');
 function req(uid,method,body){const r=request('/upload/property-image',uid,method,body);r.headers.set('Origin',origin);return r;}
 const payload=(extra={})=>({filename:'home.png',contentType:'image/png',size:png.length,propertyId:'',internal:false,...extra});
 async function start(uid='owner',extra={}){const response=await api.POST(req(uid,'POST',payload(extra)));return {response,data:await response.json()};}
 function put(id,bytes=png,type='image/png'){const d=app.state.storage_objects[id];storage.set(d.bucket+'/'+d.key,{bytes,type});}
 const complete=(id,uid='owner')=>api.PATCH(req(uid,'PATCH',{id}));
 return {app,api,start,put,complete,req,payload,signed,storage,calls,setRules:value=>rules=value};
}
test('authenticated intent is private, bounded, create-only and carries no image bytes',async()=>{
 const t=setup(),{response,data}=await t.start('owner',{propertyId:'P'});assert.equal(response.status,200);assert.equal(data.expiresIn,300);assert.equal(data.headers['If-None-Match'],'*');assert.ok(!data.url);assert.ok(!data.key);const record=t.app.state.storage_objects[data.id];assert.equal(record.uploadedBy,'owner');assert.equal(record.propertyId,'P');assert.equal(record.status,'uploading');assert.equal(record.bindings.length,0);const sign=t.signed[0];assert.equal(sign.command.input.ContentLength,png.length);assert.equal(sign.command.input.IfNoneMatch,'*');assert.equal(sign.client.config.requestChecksumCalculation,'WHEN_REQUIRED');assert.deepEqual([...sign.options.signableHeaders],['content-type','content-length','cache-control','if-none-match']);assert.ok(!t.calls.some(c=>c.constructor.name==='PutObjectCommand'));assert.deepEqual(t.app.state.properties.P,properties.P);
});
test('unauthenticated, unrelated owner and tenant cannot request existing-property uploads',async()=>{
 for(const [uid,propertyId,status] of [[null,'P',401],['other','P',403],['tenant','P',403],['owner','Q',403],['owner','missing',404]]){const t=setup(),result=await t.start(uid,{propertyId});assert.equal(result.response.status,status);assert.equal(t.signed.length,0);assert.equal(Object.keys(t.app.state.storage_objects||{}).length,0);}
 assert.equal((await setup().start('admin',{propertyId:'P'})).response.status,200);
});
test('a provisional Tenant-reported owner cannot sign an upload until documentary verification',async()=>{
 const t=setup();Object.assign(t.app.state.properties.P,{createdAs:'tenant',ownershipVerification:'pending'});
 assert.equal((await t.start('owner',{propertyId:'P'})).response.status,403);
 assert.equal(t.signed.length,0);
 t.app.state.properties.P.ownershipVerification='verified';
 assert.equal((await t.start('owner',{propertyId:'P'})).response.status,200);
});
test('original Tenant submitter may upload to their own property, never an Owner-created record',async()=>{
 const t=setup(),p=t.app.state.properties.P;
 Object.assign(p,{createdAs:'tenant',submittedByUID:'tenant',ownerUID:'',ownershipVerification:'pending',moderationStatus:'private_management'});
 assert.equal((await t.start('owner',{propertyId:'P'})).response.status,403);
 const {response,data}=await t.start('tenant',{propertyId:'P',internal:true});assert.equal(response.status,200);
 t.put(data.id);assert.equal((await t.complete(data.id,'tenant')).status,200);
 const edit=await route(t.app,'properties/[id]').PUT(request('/properties/P','tenant','PUT',{internalImages:['/api/media/'+data.id]}),context('P'));
 assert.equal(edit.status,200,await edit.clone().text());assert.equal(t.app.state.properties.P.internalImages[0],'/api/media/'+data.id);
 assert.equal((await t.start('tenant',{propertyId:'Q'})).response.status,403);
});
test('file boundaries are validated before signing, without accepting arbitrary object keys',async()=>{
 for(const size of [0,-1,1.5,20*1024*1024+1,'100']){const t=setup();assert.equal((await t.start('owner',{size})).response.status,400);assert.equal(t.signed.length,0);}
 for(const size of [1,4*1024*1024,20*1024*1024])assert.equal((await setup().start('owner',{size})).response.status,200);
 for(const contentType of ['text/html','image/svg+xml','application/pdf','image/jpeg;foo=bar'])assert.equal((await setup().start('owner',{contentType})).response.status,400);
 assert.equal((await setup().start('owner',{key:'managed/someone-else'})).response.status,400);
});
test('upload intent enforces application origins without bucket-administration permissions',async()=>{
 const t=setup(),r=t.req('owner','POST',t.payload());r.headers.delete('Origin');assert.equal((await t.api.POST(r)).status,403);
 for(const origin of ['https://unrelated.invalid','null','https://prop-bank.vercel.app.unrelated.invalid']){const t=setup(),r=t.req('owner','POST',t.payload());r.headers.set('Origin',origin);assert.equal((await t.api.POST(r)).status,403);assert.equal(t.signed.length,0);}
 const accepted=setup();accepted.setRules([]);assert.equal((await accepted.start()).response.status,200);assert.ok(!accepted.calls.some(c=>c.constructor.name==='GetBucketCorsCommand'));
});
test('verified completion returns only a managed URL and is idempotent',async()=>{
 const t=setup(),{data}=await t.start('owner',{propertyId:'P'});t.put(data.id);let response=await t.complete(data.id);assert.equal(response.status,200,await response.clone().text());assert.equal((await response.json()).url,'/api/media/'+data.id);assert.equal(t.app.state.storage_objects[data.id].status,'pending');const count=t.calls.length;response=await t.complete(data.id);assert.equal(response.status,200);assert.equal(t.calls.length,count);assert.deepEqual(t.app.state.properties.P,properties.P);
});
test('wrong uploader, expired upload and ownership transfer fail closed on completion',async()=>{
 for(const mode of ['wrong-user','expired','transferred']){const t=setup(),{data}=await t.start('owner',{propertyId:'P'});t.put(data.id);if(mode==='expired')t.app.state.storage_objects[data.id].directUploadExpiresAt=Date.now()-120000;if(mode==='transferred')t.app.state.properties.P.ownerUID='other';const response=await t.complete(data.id,mode==='wrong-user'?'other':'owner');assert.equal(response.status,mode==='expired'?409:403);assert.equal(t.app.state.storage_objects[data.id].status,'uploading');}
});
test('missing object, mismatched size/type and disguised image content never become attachable',async()=>{
 for(const mode of ['missing','size','type','content']){const t=setup(),{data}=await t.start();if(mode!=='missing')t.put(data.id,mode==='size'?Buffer.from('wrong-size'):mode==='content'?Buffer.alloc(png.length,65):png,mode==='type'?'text/html':'image/png');const response=await t.complete(data.id);assert.equal(response.status,mode==='missing'?409:400);assert.equal(t.app.state.storage_objects[data.id].status,'uploading');}
});
test('property ownership is revalidated inside completion transaction after storage inspection',async()=>{
 const t=setup(),{data}=await t.start('owner',{propertyId:'P'});t.put(data.id);const client=t.app.load('@/lib/server/r2').getR2Client(),send=client.send.bind(client);client.send=async command=>{const value=await send(command);if(command.constructor.name==='GetObjectCommand')t.app.state.properties.P.ownerUID='other';return value;};assert.equal((await t.complete(data.id)).status,403);assert.equal(t.app.state.storage_objects[data.id].status,'uploading');
});
test('verified images retain existing cross-user and cross-property binding protections',async()=>{
 const t=setup(),{data}=await t.start('owner',{propertyId:'P'});t.put(data.id);assert.equal((await t.complete(data.id)).status,200);const url='/api/media/'+data.id,media=t.app.load('@/lib/server/services/media'),db=t.app.load('@/lib/server/firestore').getDatabase(),bind=(_collection,id,data,user)=>db.runTransaction(async tx=>{const write=await media.prepareMediaBindings(tx,user,'properties',id,id,data,t.app.state.properties[id]);write();});
 await assert.rejects(()=>bind('properties','Q',{...t.app.state.properties.Q,images:[url]},{uid:'other',role:'individual'},false),/own uploaded files/);
 await assert.rejects(()=>bind('properties','Q',{...t.app.state.properties.Q,images:[url]},{uid:'owner',role:'individual'},false),/another property/);
 await assert.rejects(()=>bind('properties','P',{...t.app.state.properties.P,images:[url]},{uid:'admin',role:'admin'},false),/own uploaded files/);
 await bind('properties','P',{...t.app.state.properties.P,images:[url]},{uid:'owner',role:'individual'},false);assert.equal(t.app.state.storage_objects[data.id].status,'attached');
});
test('unverified images cannot attach and signed uploads cannot be deleted/recreated during their validity',async()=>{
 const t=setup(),{data}=await t.start('owner',{propertyId:'P'}),media=t.app.load('@/lib/server/services/media');
 await assert.rejects(()=>media.saveMediaRecord('properties','P',{...properties.P,images:['/api/media/'+data.id]},{uid:'owner',role:'individual'},false),/unavailable/);
 await assert.rejects(()=>media.cleanupMedia(data.id,{uid:'owner',role:'individual'},true),/completion window/);
 t.app.state.storage_objects[data.id].directUploadExpiresAt=Date.now()-120000;t.app.state.storage_objects[data.id].updatedAt=new Date(Date.now()-25*3600000);await media.cleanupMedia(data.id,{uid:'owner',role:'individual'});assert.equal(t.app.state.storage_objects[data.id].status,'deleted');
});
test('upload quotas bound abandoned intents and internal images remain private-only',async()=>{
 const t=setup(),day=Math.floor(Date.now()/86400000),hour=Math.floor(Date.now()/3600000);t.app.state.property_image_upload_limits={owner:{day,hour,hourCount:30,dayCount:30}};assert.equal((await t.start()).response.status,429);assert.equal(Object.keys(t.app.state.storage_objects||{}).length,0);t.app.state.property_image_upload_limits.owner={day,hour,hourCount:0,dayCount:100};assert.equal((await t.start()).response.status,429);
 const internal=setup(),{data}=await internal.start('owner',{internal:true});assert.equal(internal.app.state.storage_objects[data.id].privateOnly,true);
});
test('real SDK signs exact length/type/create-only headers without signing an empty-body checksum (offline)',async()=>{
 const sdk=require('@aws-sdk/client-s3'),{getSignedUrl}=require('@aws-sdk/s3-request-presigner'),app=isolated({}, {modules:{'@aws-sdk/client-s3':sdk,'@aws-sdk/s3-request-presigner':{getSignedUrl}}});
 const client=app.load('@/lib/server/services/property-image-direct').propertyImageSigningClient();
 const url=new URL(await getSignedUrl(client,new sdk.PutObjectCommand({Bucket:'private-test',Key:'managed/offline',ContentType:'image/png',ContentLength:123,CacheControl:'private, no-store',IfNoneMatch:'*'}),{expiresIn:300,signableHeaders:new Set(['content-type','content-length','cache-control','if-none-match'])}));
 assert.equal(url.searchParams.get('X-Amz-SignedHeaders'),'cache-control;content-length;content-type;host;if-none-match');assert.ok(![...url.searchParams.keys()].some(k=>k.toLowerCase().includes('checksum')));
});
function browserUpload(apiResponses,putResponse=new Response('',{status:200})){
 const apiCalls=[],storageCalls=[];const code=ts.transpileModule(fs.readFileSync('src/services/propertyImageUpload.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,output={};
 const policy=isolated().load('@/lib/property-image-upload');
 vm.runInNewContext(code,{exports:output,Error,JSON,fetch:async(url,init)=>{storageCalls.push({url,init});return putResponse;},require:id=>id==='@/lib/api-client'?{apiFetch:async(url,init)=>{apiCalls.push({url,init});return apiResponses.shift();}}:policy});
 return {upload:output.uploadPropertyImage,apiCalls,storageCalls};
}
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
test('browser sends binary only to R2, metadata only to authenticated API and no base64 fallback',async()=>{
 const file=new File([png],'home.png',{type:'image/png'}),intent={success:true,id:'test-id',uploadUrl:'https://example.r2.cloudflarestorage.com/upload',headers:{'Content-Type':'image/png','If-None-Match':'*'}},t=browserUpload([json(intent),json({success:true,url:'/api/media/test-id'})]);
 assert.equal(await t.upload(file,{propertyId:'P',internal:true}),'/api/media/test-id');assert.equal(t.apiCalls.length,2);assert.deepEqual(JSON.parse(t.apiCalls[0].init.body),{filename:'home.png',contentType:'image/png',size:png.length,propertyId:'P',internal:true});assert.equal(t.storageCalls[0].init.body,file);assert.equal(t.storageCalls[0].init.credentials,'omit');assert.ok(!('Authorization' in t.storageCalls[0].init.headers));assert.equal(t.apiCalls[1].init.method,'PATCH');
 for(const name of ['AddPropertyForm','EditProperty']){const source=fs.readFileSync(`src/features/properties/${name}.tsx`,'utf8');assert.match(source,/uploadPropertyImage/);assert.doesNotMatch(source,/uploadBase64Image|newImages\.push\(base64Image\)|Image saved locally/);}
});
test('browser rejects invalid types and failed PUT/completion without returning an attachment',async()=>{
 const bad=browserUpload([]);await assert.rejects(()=>bad.upload(new File(['svg'],'x.svg',{type:'image/svg+xml'})),/Choose a/);assert.equal(bad.apiCalls.length,0);
 const file=new File([png],'home.png',{type:'image/png'}),intent={success:true,id:'id',uploadUrl:'https://example.r2.cloudflarestorage.com/upload',headers:{}};
 const failedPut=browserUpload([json(intent)],new Response('',{status:403}));await assert.rejects(()=>failedPut.upload(file),/did not complete/);assert.equal(failedPut.apiCalls.length,1);
 const failedComplete=browserUpload([json(intent),json({success:false,message:'Invalid image content'},400)]);await assert.rejects(()=>failedComplete.upload(file),/Invalid image content/);
});

test('pre-creation upload is attached atomically by the normal Add Property service',async()=>{
 const t=setup(),{data}=await t.start();t.put(data.id);assert.equal((await t.complete(data.id)).status,200);const response=await route(t.app,'properties').POST(request('/properties','owner','POST',{ownerUID:'owner',propertyTitle:'Upload fixture',propertyType:'residential',configuration:'2 BHK',listingType:'rent',monthlyRent:'70000',securityDeposit:'0',location:'Test',images:['/api/media/'+data.id]}));assert.equal(response.status,200,await response.clone().text());const record=t.app.state.storage_objects[data.id];assert.equal(record.status,'attached');assert.ok(record.propertyId);assert.equal(record.bindings.length,1);assert.equal(record.bindings[0].propertyId,record.propertyId);
});
test('normal Edit Property service accepts a verified property-scoped image',async()=>{
 const t=setup(),{data}=await t.start('owner',{propertyId:'P'});t.put(data.id);assert.equal((await t.complete(data.id)).status,200);const response=await route(t.app,'properties/[id]').PUT(request('/properties/P','owner','PUT',{images:['/api/media/'+data.id]}),context('P'));assert.equal(response.status,200,await response.clone().text());assert.equal(t.app.state.storage_objects[data.id].status,'attached');assert.equal(t.app.state.properties.P.images[0],'/api/media/'+data.id);
});

for(const uid of ['owner','tenant'])test(`${uid} pre-creation upload remains uploader-scoped through finalization`,async()=>{const t=setup(),{response,data}=await t.start(uid);assert.equal(response.status,200);assert.equal(t.app.state.storage_objects[data.id].uploadedBy,uid);assert.equal(t.app.state.storage_objects[data.id].propertyId,'');t.put(data.id);assert.equal((await t.complete(data.id,uid==='owner'?'tenant':'owner')).status,403);assert.equal((await t.complete(data.id,uid)).status,200);assert.equal(t.app.state.storage_objects[data.id].status,'pending');assert.equal(Object.keys(t.app.state.properties).length,2);});
