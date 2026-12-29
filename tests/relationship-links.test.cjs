const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {isolated,users,defaults,properties,request,route,context}=require('./fixtures/native-server.cjs');
const OWNER_PHONE='+919876543210',TENANT_PHONE='+919123456789';
const {registrySeed}=require('./fixtures/mobile-registry.cjs');
const fresh=(options={})=>isolated({...registrySeed({}),users:structuredClone(users),properties:{},tenants:{},documents:{}},options);
const prove=(app,uid,phone)=>{app.claims[uid]={emailVerified:true,phoneNumber:phone,phone_number:phone,auth_time:Math.floor(Date.now()/1000)};};
const action=(app,uid,kind,claimId,extra={})=>route(app,'relationship-links').POST(request('/relationship-links',uid,'POST',{action:kind,...(claimId?{claimId}:{}),...extra}));
const claims=app=>Object.values(app.state.relationship_links||{});
const read=async(app,uid)=>{const response=await route(app,'relationship-links').GET(request('/relationship-links',uid));assert.equal(response.status,200);return response.json();};
const intake={propertyTitle:'Private Flat',propertyType:'residential',configuration:'2 BHK',location:'Private Address',createdAs:'tenant',reportedOwner:{personName:'Reported Owner',phone:'9876543210'},monthlyRent:'25000',securityDeposit:'50000',paymentDueDate:'5',agreementPeriod:'12',agreementStartDate:'2026-01-01',agreementEndDate:'2026-12-31',tenantFirstName:'Tenant',tenantEmail:'forged@invalid.test'};
async function tenantFirst(app,overrides={}){const response=await route(app,'properties').POST(request('/properties','tenant','POST',{...intake,...overrides}));assert.equal(response.status,200,await response.clone().text());return (await response.json()).property.id;}
function owned(app){app.state.properties.P={...structuredClone(properties.P),tenants:[],rentalStatus:'available',agreementHistory:[{action:'keep'}],rentLedger:{'2026-01':{status:'paid'}},historicalField:'preserve'};}

test('signed-in Owner accepts directly without recent login and duplicate acceptance is idempotent',async()=>{
 const app=fresh();prove(app,'owner',OWNER_PHONE);
 const pid=await tenantFirst(app,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}});
 const claim=claims(app)[0];await read(app,'owner');
 app.claims.owner.auth_time=1;
 const noticesBefore=Object.keys(app.state.admin_notifications||{}).length;
 const stale=await action(app,'owner','accept_owner_connection',claim.id,{expectedVersion:claim.version});
 assert.equal(stale.status,200,await stale.clone().text());
 const mailAfterFirst=Object.keys(app.state.email_deliveries||{}).length;
 assert.equal((await action(app,'owner','accept_owner_connection',claim.id)).status,200);
 assert.equal(app.state.properties[pid].connectedOwnerUID,'owner');
 assert.equal(app.state.properties[pid].relationshipHistory.filter(row=>row.action==='owner_connection_accepted').length,1);
 assert.equal(Object.values(app.state.email_deliveries||{}).filter(row=>row.eventType==='relationship.owner_connected').length,1);
 assert.equal(Object.keys(app.state.admin_notifications||{}).length,noticesBefore);
 assert.equal(Object.keys(app.state.email_deliveries||{}).length,mailAfterFirst);
 assert.equal((await read(app,'owner')).connections.some(row=>row.id===claim.id&&row.status!=='linked'),false);
 const ownedResponse=await route(app,'properties').GET(request('/properties?ownerUID=owner','owner'));
 assert.equal(ownedResponse.status,200);assert.equal((await ownedResponse.json()).properties.some(row=>row.id===pid),true);
 prove(app,'other',OWNER_PHONE);
 assert.equal((await action(app,'other','accept_owner_connection',claim.id)).status,403);
 assert.equal((await route(app,'relationship-links').POST(request('/relationship-links','expired-owner','POST',{action:'accept_owner_connection',claimId:claim.id}))).status,401);
});

test('Owner acceptance within the recent-login window needs no second verification',async()=>{
 const app=fresh();prove(app,'owner',OWNER_PHONE);
 const pid=await tenantFirst(app,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}});
 const claim=claims(app)[0];
 app.claims.owner.auth_time=Math.floor(Date.now()/1000)-240;
 const accepted=await action(app,'owner','accept_owner_connection',claim.id,{expectedVersion:claim.version});
 assert.equal(accepted.status,200,await accepted.clone().text());
 assert.equal(app.state.properties[pid].connectedOwnerUID,'owner');
 assert.equal(app.state.relationship_links[claim.id].status,'linked');
 assert.equal(Object.values(app.state.email_deliveries||{}).filter(row=>row.eventType==='relationship.owner_connected').length,1);
});
async function invite(app,overrides={}){const response=await route(app,'tenants').POST(request('/tenants','owner','POST',{propertyId:'P',ownerUID:'owner',tenants:[{firstName:'Tenant',lastName:'Name',email:'tenant@test.invalid',phone:'9123456789',monthlyRent:'25000',securityDeposit:'50000',leaseStartDate:'2026-01-01',leaseEndDate:'2026-12-31',paymentDueDate:'5',...overrides}]}));assert.equal(response.status,200,await response.clone().text());return claims(app).find(c=>c.relationship==='tenant');}
const approval=(app,pid,uid='owner')=>{app.state.documents.D={id:'D',propertyId:pid};return route(app,'owner-verification').POST(request('/owner-verification','admin','POST',{propertyId:pid,ownerUID:uid,evidenceDocumentId:'D',reviewNote:'Evidence independently reviewed',expectedVersion:0}));};

test('Indian contact canonicalization validates strict national and E.164 forms',()=>{const normalize=fresh().load('@/lib/indian-phone').indianMobile;for(const raw of ['9876543210','+91 9876543210','+91 (98765) 43210'])assert.equal(normalize(raw),OWNER_PHONE);for(const raw of ['123','5123456789','+449876543210','919876543210','9876543210abc','++919876543210',null,123])assert.equal(normalize(raw),null);});

test('tenant-created property persists unregistered owner discovery without granting ownership or trusting submitted tenant email',async()=>{const app=fresh();delete app.state.users.owner;const pid=await tenantFirst(app);const property=app.state.properties[pid],claim=claims(app)[0];assert.equal(property.ownerUID,'');assert.equal(property.reportedOwner.phone,'9876543210');assert.equal(property.reportedOwner.phoneE164,OWNER_PHONE);assert.equal(claim.contactE164,OWNER_PHONE);assert.equal(claim.candidateUID,'');assert.equal(claim.status,'verification_required');assert.equal(property.tenants[0].userUID,'tenant');assert.equal(property.tenants[0].email,'tenant@test.invalid');assert.equal(Object.keys(app.state.properties).length,1);});

test('private Tenant submission stages one Admin notice and one Owner invitation; retry creates no duplicates',async()=>{
 const app=fresh();prove(app,'owner',OWNER_PHONE);const details={...intake.reportedOwner,email:'owner@test.invalid'};
 const pid=await tenantFirst(app,{reportedOwner:details});assert.equal(await tenantFirst(app,{reportedOwner:details}),pid);
 assert.equal(app.state.properties[pid].moderationStatus,'private_management');assert.equal(claims(app).length,1);
 const notices=Object.values(app.state.admin_notifications||{}).filter(row=>row.propertyId===pid);assert.equal(notices.length,1);assert.equal(notices[0].title,'Tenant Property Added');assert.equal(notices[0].destination,`/admin?tab=properties&propertyId=${pid}`);
 const feed=await route(app,'admin/notifications/feed').GET(request('/admin/notifications/feed','admin'));assert.equal(feed.status,200);const card=(await feed.json()).items.find(row=>row.propertyId===pid);assert.equal(card.tenantProperty.propertyName,'Private Flat');assert.equal(card.tenantProperty.connectionStatus,'Awaiting Owner Response');assert.equal(card.destination,`/admin?tab=properties&propertyId=${pid}`);
 assert.equal(Object.values(app.state.email_deliveries||{}).filter(row=>row.eventType==='relationship.owner_invitation').length,1);
 assert.equal(Object.values(app.state.email_deliveries||{}).filter(row=>row.eventType==='property.submitted').length,0);
});

test('Owner rejection notifies Tenant once and cannot create a second decision',async()=>{
 const app=fresh();prove(app,'owner',OWNER_PHONE);const pid=await tenantFirst(app,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}}),claim=claims(app)[0];
 assert.equal((await action(app,'owner','reject',claim.id)).status,200);assert.equal((await action(app,'owner','reject',claim.id)).status,200);
 assert.equal(app.state.relationship_links[claim.id].status,'rejected');assert.equal(app.state.properties[pid].ownerUID,'');
 const notices=Object.values(app.state.email_deliveries||{}).filter(row=>row.eventType==='relationship.owner_rejected');assert.equal(notices.length,1);assert.equal(notices[0].recipientUID,'tenant');
});
test('private submission Admin card shows property and Tenant without delivery metadata',()=>{
 const source=fs.readFileSync('src/features/admin/AdminNotificationFeed.tsx','utf8');const card=source.slice(source.indexOf('{n.tenantProperty?<>'),source.indexOf('</>:n.enquiry?<>'));
 assert.match(card,/Tenant Property Added/);assert.match(card,/Owner connection:/);assert.match(card,/View Property/);assert.match(card,/openNotice\(n\)/);assert.doesNotMatch(card,/emailStatus|Internal reference|propertyId/);
});

test('verified reported Owner gains private management on acceptance without publishing',async()=>{
 class Command{constructor(input){this.input=input;}};class S3Client{};
 const app=fresh({modules:{'@aws-sdk/client-s3':{S3Client,GetObjectCommand:Command,HeadObjectCommand:Command,PutObjectCommand:Command},'@aws-sdk/s3-request-presigner':{getSignedUrl:async()=>''}}}),details={email:'owner@test.invalid',personName:'Owner'},structuredAddress={structured:{buildingName:'Maple Society',streetLocality:'Central locality',city:'Pune',state:'Maharashtra',postalCode:'411001',country:'India'},legacyText:''};
 prove(app,'owner',OWNER_PHONE);
 const pid=await tenantFirst(app,{reportedOwner:{...intake.reportedOwner,...details},structuredAddress,buildingName:'Maple Society'}),claim=claims(app)[0],beforeNotices=Object.keys(app.state.admin_notifications||{}).length;
 app.state.properties[pid].ownerName='Stale reported name';app.state.properties[pid].ownerEmail='stale@example.invalid';
 const beforeConnection=await(await route(app,'properties/[id]').GET(request(`/properties/${pid}`,'tenant'),context(pid))).json();assert.equal(beforeConnection.property.ownerName,'');assert.equal(beforeConnection.property.ownerEmail,'');
 const ownerView=await read(app,'owner'),connection=ownerView.connections[0];
 assert.equal(connection.propertyId,undefined);assert.equal(connection.propertyLabel,'Private Flat');assert.equal(connection.acceptanceReady,true);assert.equal(connection.status,'verification_required');
 assert.equal(connection.review.propertyType,'residential');assert.equal(connection.review.configuration,'2 BHK');assert.equal(connection.review.buildingName,'Maple Society');assert.equal(connection.review.locality,'Central locality');assert.equal(connection.review.city,'Pune');assert.equal(connection.review.tenantName,'Tenant');assert.equal(connection.review.requestStatus,'Awaiting Owner response');assert.ok(connection.review.requestDate);
 for(const key of ['address','unitNumber','monthlyRent','securityDeposit','agreementStartDate','agreementEndDate','phone','email'])assert.equal(connection.review[key],undefined);
 assert.equal((await action(app,'owner','accept_owner_connection',claim.id,{expectedVersion:connection.version})).status,200);
 assert.equal(app.state.properties[pid].ownerUID,'');assert.equal(app.state.properties[pid].connectedOwnerUID,'owner');assert.equal(app.state.properties[pid].ownershipVerification,'pending');assert.equal(app.state.relationship_links[claim.id].status,'linked');assert.equal(app.state.relationship_links[claim.id].confirmedByUID,'owner');assert.equal(Object.keys(app.state.admin_notifications||{}).length,beforeNotices);
 const canonical=Object.values(app.state.tenants).find(row=>row.propertyId===pid);assert.equal(canonical.connectedOwnerUID,'owner');assert.equal(app.state.properties[pid].tenants[0].connectedOwnerUID,'owner');
 assert.equal((await action(app,'owner','accept_owner_connection',claim.id)).status,200);assert.equal(app.state.properties[pid].relationshipHistory.filter(row=>row.action==='owner_connection_accepted').length,1);
 const ownerNotices=Object.values(app.state.email_deliveries||{}).filter(row=>row.eventType==='relationship.owner_connected');assert.equal(ownerNotices.length,1);assert.equal(ownerNotices[0].recipientUID,'tenant');assert.match(JSON.stringify(ownerNotices[0]),/Private Flat/);
 const preview=await route(app,'properties/[id]').GET(request(`/properties/${pid}`,'owner'),context(pid));assert.equal(preview.status,200);const safe=(await preview.json()).property;assert.equal(safe.userRole,'owner');assert.equal(safe.ownerConnectionStatus,'connected');assert.equal(safe.title,'Private Flat');assert.equal(safe.ownerName,'Owner');assert.equal(safe.ownerEmail,'owner@test.invalid');
 const ownerRefresh=await(await route(app,'properties/[id]').GET(request(`/properties/${pid}`,'owner'),context(pid))).json();assert.equal(ownerRefresh.property.ownerEmail,'owner@test.invalid');
 const adminDetail=await(await route(app,'properties/[id]').GET(request(`/properties/${pid}`,'admin'),context(pid))).json();assert.equal(adminDetail.property.ownerName,'Owner');assert.equal(adminDetail.property.ownerEmail,'owner@test.invalid');
 assert.equal((await route(app,'properties/[id]').PUT(request(`/properties/${pid}`,'owner','PUT',{description:'Owner management update'}),context(pid))).status,200);
 const owned=await(await route(app,'properties').GET(request('/properties?ownerUID=owner','owner'))).json();assert.equal(owned.properties.find(row=>row.id===pid)?.userRole,'owner');assert.equal(owned.properties.find(row=>row.id===pid)?.ownerConnectionStatus,'connected');
 const refreshed=await(await route(app,'properties').GET(request('/properties?ownerUID=owner','owner'))).json();assert.equal(refreshed.properties.find(row=>row.id===pid)?.userRole,'owner');
 const hubResponse=await route(app,'property-hub').GET(request('/property-hub?cursor=&negotiationRole=&negotiationCursor=','owner'));assert.equal(hubResponse.status,200,await hubResponse.clone().text());const hub=(await hubResponse.json());assert.equal(hub.hubs.some(row=>row.property.id===pid),true);
 const tenantList=await route(app,'tenants').GET(request(`/tenants?propertyId=${pid}`,'owner'));assert.equal(tenantList.status,200);assert.equal((await tenantList.json()).tenants.length,1);
 const unrelated=await(await route(app,'properties').GET(request('/properties?ownerUID=other','other'))).json();assert.equal((unrelated.properties||[]).some(row=>row.id===pid),false);
 assert.equal((await route(app,'properties/[id]').PUT(request(`/properties/${pid}`,'other','PUT',{description:'Unauthorized'}),context(pid))).status,403);
 assert.equal((await route(app,'properties/[id]').GET(request(`/properties/${pid}`,'other'),context(pid))).status,404);
 assert.equal((await route(app,'property-hub').GET(request(`/property-hub?propertyId=${pid}`,'owner'))).status,200);
 const rented=await(await route(app,'properties/tenant').GET(request('/properties/tenant?tenantUID=tenant','tenant'))).json();assert.equal(rented.properties.some(row=>row.id===pid),true);assert.equal(rented.properties.find(row=>row.id===pid).ownerEmail,'owner@test.invalid');assert.equal(rented.properties.find(row=>row.id===pid).ownerName,'Owner');
 const detail=await(await route(app,'properties/[id]').GET(request(`/properties/${pid}`,'tenant'),context(pid))).json();assert.equal(detail.property.ownerEmail,'owner@test.invalid');assert.equal(detail.property.ownerName,'Owner');
 const anonymous=await route(app,'properties/[id]').GET(request(`/properties/${pid}`,null),context(pid));assert.equal(anonymous.status,404);const publicList=await(await route(app,'properties').GET(request('/properties'))).json();assert.equal((publicList.properties||[]).some(row=>row.id===pid),false);
 assert.equal(Object.values(app.state.tenants).find(row=>row.propertyId===pid).ownerUID||'','');
 const upload=request('/upload/property-image','owner','POST',{filename:'home.png',contentType:'image/png',size:100,propertyId:pid,internal:false});upload.headers.set('Origin','https://prop-bank.vercel.app');
 assert.equal((await route(app,'upload/property-image').POST(upload)).status,200);
 const assetId='11111111-1111-4111-8111-111111111111';
 app.state.documents.Private={id:'Private',propertyId:pid,userUID:'tenant',fileUrl:`/api/media/${assetId}`,documentType:'Agreement'};
 app.state.storage_objects={[assetId]:{id:assetId,bucket:'propbank-private-test',key:`managed/${assetId}`,uploadedBy:'tenant',propertyId:pid,filename:'agreement.pdf',contentType:'application/pdf',size:3,status:'attached',privateOnly:true,bindings:[{collection:'documents',id:'Private',propertyId:pid,field:'fileUrl'}]}};
 // Isolated fixture has no R2 object; reaching provider failure proves the Owner passed media authorization.
 assert.equal((await route(app,'media/[id]').GET(request(`/media/${assetId}`,'owner'),context(assetId))).status,502);
 assert.equal((await approval(app,pid)).status,200);assert.equal(app.state.properties[pid].ownershipVerification,'verified');
 assert.equal(app.state.properties[pid].ownerUID,'owner');assert.equal(app.state.relationship_links[claim.id].status,'linked');
 const conflicting=fresh();prove(conflicting,'owner',OWNER_PHONE);const conflictId=await tenantFirst(conflicting,{reportedOwner:{...intake.reportedOwner,...details}}),conflict=claims(conflicting)[0];
 for(const record of Object.values(conflicting.state.tenants))if(record.propertyId===conflictId)record.ownerUID='other';
 assert.equal((await action(conflicting,'owner','accept_owner_connection',conflict.id)).status,409);assert.equal(conflicting.state.properties[conflictId].ownerUID,'');
 const rejected=fresh();prove(rejected,'owner',OWNER_PHONE);const rejectedPid=await tenantFirst(rejected,{reportedOwner:{...intake.reportedOwner,...details}}),rejectedClaim=claims(rejected)[0];
 assert.equal((await action(rejected,'owner','reject',rejectedClaim.id)).status,200);assert.equal(rejected.state.properties[rejectedPid].ownerUID,'');assert.equal(rejected.state.relationship_links[rejectedClaim.id].status,'rejected');
 rejected.state.properties[rejectedPid].ownerName='Stale reported name';rejected.state.properties[rejectedPid].ownerEmail='stale@example.invalid';
 const rejectedDetail=await(await route(rejected,'properties/[id]').GET(request(`/properties/${rejectedPid}`,'tenant'),context(rejectedPid))).json();assert.equal(rejectedDetail.property.ownerName,'');assert.equal(rejectedDetail.property.ownerEmail,'');
 assert.equal((await route(rejected,'properties/[id]').PUT(request(`/properties/${rejectedPid}`,'owner','PUT',{description:'Unauthorized'}),context(rejectedPid))).status,403);
});

test('Owner-created property keeps its authorized Owner Information',async()=>{
 const app=fresh();owned(app);
 const response=await route(app,'properties/[id]').GET(request('/properties/P','owner'),context('P'));
 assert.equal(response.status,200);const property=(await response.json()).property;
 assert.equal(property.ownerName,'Owner');assert.equal(property.ownerEmail,'owner@test.invalid');
});

test('Owner Information hides unavailable contact rows instead of rendering placeholders',()=>{
 const source=fs.readFileSync('src/features/properties/PropertyDetails.tsx','utf8');
 assert.match(source,/hasDisplayValue\(property\.ownerName\)/);
 assert.match(source,/hasDisplayValue\(property\.ownerEmail\)/);
 assert.doesNotMatch(source,/'Not available'/);
});

test('revoked or conflicting Owner invitations cannot grant management',async()=>{
 const revoked=fresh();prove(revoked,'owner',OWNER_PHONE);
 const pid=await tenantFirst(revoked,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}}),claim=claims(revoked)[0];
 revoked.state.relationship_links[claim.id].status='revoked';
 assert.equal((await action(revoked,'owner','accept_owner_connection',claim.id)).status,409);
 assert.equal((await route(revoked,'properties/[id]').PUT(request(`/properties/${pid}`,'owner','PUT',{description:'Unauthorized'}),context(pid))).status,403);
 const conflict=fresh();prove(conflict,'owner',OWNER_PHONE);
 const conflictPid=await tenantFirst(conflict,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}}),pending=claims(conflict)[0];
 conflict.state.relationship_links['other-linked']={...pending,id:'other-linked',status:'linked',candidateUID:'other',confirmedByUID:'other'};
 assert.equal((await action(conflict,'owner','accept_owner_connection',pending.id)).status,409);
 assert.equal(conflict.state.properties[conflictPid].connectedOwnerUID||'','');
});

test('ownership transfer removes previous connected Owner management without changing public visibility',async()=>{
 const app=fresh();prove(app,'owner',OWNER_PHONE);
 const pid=await tenantFirst(app,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}}),claim=claims(app)[0];
 assert.equal((await action(app,'owner','accept_owner_connection',claim.id)).status,200);
 app.state.properties[pid].ownerUID='other';app.state.properties[pid].ownershipVerification='verified';
 assert.equal((await action(app,'owner','accept_owner_connection',claim.id)).status,409);
 assert.equal((await route(app,'properties/[id]').PUT(request(`/properties/${pid}`,'owner','PUT',{description:'Stale Owner'}),context(pid))).status,403);
 const listed=await(await route(app,'properties').GET(request('/properties?ownerUID=owner','owner'))).json();assert.equal((listed.properties||[]).some(row=>row.id===pid),false);
 assert.equal((await route(app,'properties').GET(request('/properties'))).status,200);
});

test('accepted Owner can manage a replacement tenancy without documentary listing approval',async()=>{
 const app=fresh();prove(app,'owner',OWNER_PHONE);
 const pid=await tenantFirst(app,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}}),claim=claims(app)[0];
 assert.equal((await action(app,'owner','accept_owner_connection',claim.id)).status,200);
 const previous=Object.values(app.state.tenants).find(row=>row.propertyId===pid);
 previous.isActive=false;app.state.properties[pid].tenants=app.state.properties[pid].tenants.map(row=>({...row,isActive:false}));app.state.properties[pid].rentalStatus='available';
 const response=await route(app,'tenants').POST(request('/tenants','owner','POST',{propertyId:pid,ownerUID:'owner',tenants:[{firstName:'Next',lastName:'Tenant',email:'next@test.invalid',phone:'9123456785',monthlyRent:'25000',securityDeposit:'0'}]}));
 assert.equal(response.status,200,await response.clone().text());
 const added=Object.values(app.state.tenants).find(row=>row.propertyId===pid&&row.id!==previous.id);assert.ok(added);assert.equal(added.ownerUID,'');
 assert.equal(app.state.properties[pid].moderationStatus,'private_management');
});

test('accepted Owner can request agreement renewal consent for the linked tenancy',async()=>{
 const app=fresh();prove(app,'owner',OWNER_PHONE);
 const pid=await tenantFirst(app,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}}),claim=claims(app)[0];
 assert.equal((await action(app,'owner','accept_owner_connection',claim.id)).status,200);
 app.state.properties[pid].agreementStatus='active';
 const response=await route(app,'agreements/request-renewal').POST(request('/agreements/request-renewal','owner','POST',{propertyId:pid,action:'request-consent'}));
 assert.equal(response.status,200,await response.clone().text());
 assert.equal(app.state.properties[pid].agreementRequest.ownerUID,'owner');
 assert.equal(app.state.properties[pid].agreementRequest.counterpartUID,'tenant');
});

test('Admin documentary decisions do not remove accepted private management',async()=>{
 const app=fresh();prove(app,'owner',OWNER_PHONE);
 const pid=await tenantFirst(app,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}}),claim=claims(app)[0];
 assert.equal((await action(app,'owner','accept_owner_connection',claim.id)).status,200);
 const api=route(app,'owner-verification');
 const decision=(kind,version,extra={})=>api.POST(request('/owner-verification','admin','POST',{propertyId:pid,action:kind,expectedVersion:version,...extra}));
 assert.equal((await decision('reject',0,{reason:'Document could not be verified'})).status,200);
 assert.equal(app.state.properties[pid].ownerUID,'');assert.equal(app.state.properties[pid].ownershipVerification,'rejected');assert.equal(app.state.relationship_links[claim.id].status,'linked');
 app.state.properties[pid].ownershipVerification='pending';
 const missingEvidence = await decision('approve',1,{
 ownerUID:'owner',
 evidenceDocumentId:'D',
 reviewNote:'Evidence reviewed'
});
assert.equal(missingEvidence.status,400);
assert.match(await missingEvidence.text(),/Evidence document must be available and belong to this property/);
assert.equal(app.state.properties[pid].ownerUID,'');
assert.equal(app.state.relationship_links[claim.id].status,'linked');
 app.state.properties[pid].ownershipVerification='rejected';
 assert.equal((await decision('reconsider',1)).status,200);
 assert.equal(app.state.properties[pid].ownerUID,'');assert.equal(app.state.properties[pid].ownershipVerification,'pending');assert.equal(app.state.relationship_links[claim.id].status,'linked');assert.equal(app.state.relationship_links[claim.id].confirmedByUID,'owner');
 const acceptedPreview=await route(app,'properties/[id]').GET(request(`/properties/${pid}`,'owner'),context(pid));assert.equal(acceptedPreview.status,200);assert.equal((await acceptedPreview.json()).property.userRole,'owner');
 app.state.documents.D={id:'D',propertyId:pid};
 assert.equal((await decision('approve',2,{ownerUID:'owner',evidenceDocumentId:'D',reviewNote:'Evidence reviewed'})).status,200);
 assert.equal(app.state.properties[pid].ownerUID,'owner');assert.equal(app.state.relationship_links[claim.id].status,'linked');
});
test('legacy provisional owner reference is denied and Admin rejection clears it',async()=>{
 const app=fresh();prove(app,'owner',OWNER_PHONE);
 const pid=await tenantFirst(app,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}}),claim=claims(app)[0];
 assert.equal((await action(app,'owner','accept_owner_connection',claim.id)).status,200);
 app.state.properties[pid].ownerUID='owner';app.state.properties[pid].tenants[0].ownerUID='owner';app.state.relationship_links[claim.id].status='linked';
 const tenancy=Object.values(app.state.tenants).find(row=>row.propertyId===pid);tenancy.ownerUID='owner';
 assert.equal((await route(app,'properties/[id]').GET(request(`/properties/${pid}`,'owner'),context(pid))).status,404);
 assert.equal((await route(app,'properties/[id]').PUT(request(`/properties/${pid}`,'owner','PUT',{propertyTitle:'Unauthorized edit'}),context(pid))).status,403);
 const owned=await(await route(app,'properties').GET(request('/properties?ownerUID=owner','owner'))).json();assert.equal(!!owned.properties?.some(row=>row.id===pid),false);
 const rented=await(await route(app,'properties/tenant').GET(request('/properties/tenant?tenantUID=tenant','tenant'))).json();assert.equal(rented.properties.some(row=>row.id===pid),true);
 const rejected=await route(app,'owner-verification').POST(request('/owner-verification','admin','POST',{propertyId:pid,action:'reject',reason:'Evidence not verified',expectedVersion:0}));
 assert.equal(rejected.status,200);assert.equal(app.state.properties[pid].ownerUID,'');assert.equal(app.state.properties[pid].tenants[0].ownerUID,'');assert.equal(tenancy.ownerUID,'');
 assert.equal((await route(app,'owner-verification').POST(request('/owner-verification','admin','POST',{propertyId:pid,action:'reconsider',expectedVersion:1}))).status,200);
 assert.equal(app.state.relationship_links[claim.id].status,'linked');
});

test('later verified owner registration discovers request; admin evidence approval links original property while tenant retains access',async()=>{const app=fresh();delete app.state.users.owner;const pid=await tenantFirst(app);prove(app,'owner',OWNER_PHONE);const registration=await app.load('@/lib/server/services/users').createUser(request('/auth/user','owner','POST',{uid:'owner',email:'owner@test.invalid',name:'Owner',phoneNumber:'9876543210',role:'individual'}),true);assert.equal(registration.status,200);const list=await read(app,'owner');assert.equal(list.phoneVerified,true);assert.equal(list.links.length,1);const claim=list.links[0];assert.equal(claim.propertyId,undefined);assert.equal(JSON.stringify(list).includes('Private Address'),false);assert.equal((await action(app,'owner','request_owner_verification',claim.id)).status,200);assert.equal(app.state.properties[pid].ownerUID,'');assert.equal((await route(app,'properties/[id]').GET(request(`/properties/${pid}`,'owner'),context(pid))).status,404);assert.equal((await approval(app,pid)).status,200);assert.equal(app.state.properties[pid].ownerUID,'owner');const owned=await(await route(app,'properties').GET(request('/properties?ownerUID=owner','owner'))).json();assert.equal(owned.properties[0].id,pid);const rented=await(await route(app,'properties/tenant').GET(request('/properties/tenant?tenantUID=tenant','tenant'))).json();assert.equal(rented.properties[0].id,pid);assert.equal(Object.keys(app.state.properties).length,1);assert.equal(claims(app)[0].status,'linked');});

test('unverified profile contact, spoofed token phone and wrong account cannot discover or read private candidate data',async()=>{const app=fresh();const pid=await tenantFirst(app);app.state.users.owner.phoneNumber=OWNER_PHONE;assert.equal((await action(app,'owner','discover')).status,200);assert.equal((await read(app,'owner')).links.length,0);app.claims.owner={phone_number:OWNER_PHONE};assert.equal((await read(app,'owner')).phoneVerified,false);prove(app,'other',TENANT_PHONE);assert.equal((await action(app,'other','request_owner_verification',claims(app)[0].id)).status,403);assert.equal((await route(app,'properties/[id]').GET(request(`/properties/${pid}`,'other'),context(pid))).status,404);});

test('owner-created invitation for an unregistered tenant stays pending; later verified tenant confirms, then original owner approves account',async()=>{const app=fresh();owned(app);delete app.state.users.tenant;const claim=await invite(app);assert.equal(claim.candidateUID,'');assert.ok(!app.state.tenants[claim.tenantId].userUID);app.state.users.tenant=structuredClone(users.tenant);prove(app,'tenant',TENANT_PHONE);await action(app,'tenant','discover');assert.equal((await read(app,'tenant')).links[0].status,'pending_tenant_acceptance');const before=await(await route(app,'properties/tenant').GET(request('/properties/tenant?tenantUID=tenant','tenant'))).json();assert.equal(before.count,0);assert.equal((await action(app,'tenant','confirm_tenancy',claim.id)).status,200);assert.equal(app.state.relationship_links[claim.id].status,'pending_owner_authorization');assert.ok(!app.state.tenants[claim.tenantId].userUID);prove(app,'owner',OWNER_PHONE);const ownerView=await read(app,'owner');assert.equal(ownerView.approvals[0].candidateUID,undefined);assert.equal(ownerView.approvals[0].id,claim.id);assert.equal((await action(app,'owner','approve_tenancy',claim.id)).status,200);assert.equal(app.state.tenants[claim.tenantId].userUID,'tenant');const after=await(await route(app,'properties/tenant').GET(request('/properties/tenant?tenantUID=tenant','tenant'))).json();assert.equal(after.properties[0].id,'P');assert.equal(app.state.properties.P.ownerUID,'owner');});

test('existing verified matching tenant still must confirm an authenticated owner invitation',async()=>{const app=fresh();owned(app);prove(app,'tenant',TENANT_PHONE);const claim=await invite(app,{userUID:'other'});assert.equal(claim.candidateUID,'tenant');assert.ok(!app.state.tenants[claim.tenantId].userUID);assert.equal((await route(app,'properties/[id]').GET(request('/properties/P','tenant'),context('P'))).status,404);assert.equal((await route(app,'property-hub').GET(request('/property-hub?propertyId=P','tenant'))).status,403);await action(app,'tenant','discover');assert.equal((await action(app,'tenant','confirm_tenancy',claim.id)).status,200);assert.equal(app.state.properties.P.tenants[0].userUID,'tenant');assert.equal(app.state.relationship_links[claim.id].status,'linked');});

test('owner-created rented property also persists pending tenant invitation without email auto-linking',async()=>{const app=fresh();prove(app,'tenant',TENANT_PHONE);const response=await route(app,'properties').POST(request('/properties','owner','POST',{propertyTitle:'Owned Flat',propertyType:'residential',configuration:'2 BHK',ownerUID:'owner',location:'Private',listingType:'rent',rentalStatus:'rented',tenantFirstName:'Tenant',tenantLastName:'Name',tenantEmail:'tenant@test.invalid',mobileNumber:'9123456789',monthlyRent:'25000',securityDeposit:'0'}));assert.equal(response.status,200,await response.clone().text());const pid=(await response.json()).property.id;assert.ok(!app.state.properties[pid].tenants[0].userUID);assert.equal(app.state.properties[pid].tenants[0].linkConfirmationRequired,true);assert.equal(claims(app)[0].propertyId,pid);assert.equal((await action(app,'tenant','confirm_tenancy',claims(app)[0].id)).status,200);assert.equal(app.state.properties[pid].tenants[0].userUID,'tenant');});

test('email changes invalidate unlinked claims and another account cannot replace a bound candidate',async()=>{const app=fresh();owned(app);prove(app,'tenant',TENANT_PHONE);const claim=await invite(app);app.claims.tenant.email='changed@example.com';assert.equal((await action(app,'tenant','confirm_tenancy',claim.id)).status,403);prove(app,'other',TENANT_PHONE);await action(app,'other','discover');assert.equal((await read(app,'other')).links.length,0);assert.equal((await action(app,'other','confirm_tenancy',claim.id)).status,403);assert.ok(!app.state.tenants[claim.tenantId].userUID);});

test('wrong verified number and stale sign-in cannot confirm a claim; arbitrary UID and phone parameters are rejected',async()=>{const app=fresh();owned(app);prove(app,'tenant',TENANT_PHONE);const claim=await invite(app);prove(app,'other',OWNER_PHONE);assert.equal((await action(app,'other','confirm_tenancy',claim.id)).status,403);app.claims.tenant.auth_time=1;assert.equal((await action(app,'tenant','confirm_tenancy',claim.id)).status,403);assert.equal((await action(app,'tenant','discover',undefined,{phone:OWNER_PHONE})).status,400);assert.equal((await action(app,'tenant','confirm_tenancy',claim.id,{ownerUID:'tenant'})).status,400);});

test('repeated discovery, property submission and simultaneous confirmations do not duplicate properties, tenancy or notifications',async()=>{const app=fresh();prove(app,'owner',OWNER_PHONE);const pid=await tenantFirst(app);assert.equal(await tenantFirst(app),pid);assert.equal(Object.keys(app.state.properties).length,1);await action(app,'owner','discover');await action(app,'owner','discover');assert.equal(claims(app).length,1);owned(app);prove(app,'tenant',TENANT_PHONE);const claim=await invite(app);const results=await Promise.all([action(app,'tenant','confirm_tenancy',claim.id),action(app,'tenant','confirm_tenancy',claim.id)]);assert.ok(results.every(r=>r.status===200));assert.equal(Object.values(app.state.tenants).filter(t=>t.propertyId==='P').length,1);assert.equal(app.state.properties.P.tenants.length,1);assert.equal(Object.values(app.state.email_deliveries).filter(e=>e.eventType==='relationship.tenant_linked').length,2);});

test('competing established owner and tenant relationships cannot be overwritten',async()=>{const app=fresh();prove(app,'owner',OWNER_PHONE);const pid=await tenantFirst(app);await action(app,'owner','request_owner_verification',claims(app)[0].id);app.state.properties[pid].ownerUID='other';assert.equal((await approval(app,pid)).status,409);owned(app);prove(app,'tenant',TENANT_PHONE);const claim=await invite(app);app.state.tenants[claim.tenantId].userUID='other';assert.equal((await action(app,'tenant','confirm_tenancy',claim.id)).status,409);assert.equal(app.state.tenants[claim.tenantId].userUID,'other');});

test('multiple properties for one verified owner are independently reviewed and never duplicated',async()=>{const app=fresh();prove(app,'owner',OWNER_PHONE);const first=await tenantFirst(app),second=await tenantFirst(app,{propertyTitle:'Second Flat',location:'Second private address'});assert.notEqual(first,second);assert.equal((await read(app,'owner')).links.length,2);const firstClaim=claims(app).find(row=>row.propertyId===first);assert.equal((await action(app,'owner','request_owner_verification',firstClaim.id)).status,200);assert.equal((await approval(app,first)).status,200);assert.equal(app.state.properties[second].ownerUID,'');assert.equal(Object.keys(app.state.properties).length,2);});

test('linking preserves rent, agreements, deposits, documents, histories and other tenant records',async()=>{const app=fresh();owned(app);prove(app,'tenant',TENANT_PHONE);app.state.documents.D={propertyId:'P',fileUrl:'private-document',status:'submitted'};app.state.tenants.OLD={id:'OLD',propertyId:'P',ownerUID:'owner',isActive:false,userUID:'other',notes:'historic'};app.state.properties.P.tenants=[{id:'OLD',isActive:false,userUID:'other'}];const claim=await invite(app);const before=structuredClone(app.state.properties.P),doc=structuredClone(app.state.documents.D),old=structuredClone(app.state.tenants.OLD);assert.equal((await action(app,'tenant','confirm_tenancy',claim.id)).status,200);const after=app.state.properties.P;for(const field of ['monthlyRent','securityDeposit','agreementStartDate','agreementEndDate','agreementHistory','rentLedger','historicalField'])assert.deepEqual(after[field],before[field]);assert.deepEqual(app.state.documents.D,doc);assert.deepEqual(app.state.tenants.OLD,old);assert.equal(after.tenants.length,2);});

test('malformed reported contacts are rejected without persisting canonical matching fields',async()=>{const app=fresh();const response=await route(app,'properties').POST(request('/properties','tenant','POST',{...intake,reportedOwner:{personName:'Owner',phone:'invalid'}}));assert.equal(response.status,400);assert.equal(claims(app).length,0);owned(app);const invalid=await route(app,'tenants').POST(request('/tenants','owner','POST',{propertyId:'P',ownerUID:'owner',tenants:[{firstName:'A',lastName:'B',email:'tenant@test.invalid',phone:'123'}]}));assert.equal(invalid.status,400);assert.equal(Object.keys(app.state.tenants).length,0);});

test('phone lookup responses reveal no account existence or private profile to non-admins',async()=>{const app=fresh();const api=route(app,'users/search');const known=await(await api.GET(request('/users/search?phone=456','owner'))).json(),unknown=await(await api.GET(request('/users/search?phone=9999999999','owner'))).json();assert.deepEqual(known,unknown);assert.equal(known.user,undefined);assert.equal((await api.GET(request('/users/search?phone=456',null))).status,401);});

test('rejected and deactivated invitations cannot be confirmed or rediscovered as new claims',async()=>{const app=fresh();owned(app);prove(app,'tenant',TENANT_PHONE);const claim=await invite(app);assert.equal((await action(app,'tenant','reject',claim.id)).status,200);assert.equal((await action(app,'tenant','confirm_tenancy',claim.id)).status,409);await action(app,'tenant','discover');assert.equal(app.state.relationship_links[claim.id].status,'rejected');app.state.relationship_links[claim.id].status='pending_tenant_acceptance';app.state.tenants[claim.tenantId].isActive=false;assert.equal((await action(app,'tenant','confirm_tenancy',claim.id)).status,409);});

test('owner approval rechecks current email and active account instead of trusting an old confirmation',async()=>{const app=fresh();owned(app);app.claims.tenant={emailVerified:false};const claim=await invite(app);prove(app,'tenant',TENANT_PHONE);await action(app,'tenant','discover');await action(app,'tenant','confirm_tenancy',claim.id);prove(app,'owner',OWNER_PHONE);app.claims.tenant.email='changed@example.com';assert.equal((await action(app,'owner','approve_tenancy',claim.id)).status,409);assert.ok(!app.state.tenants[claim.tenantId].userUID);});

test('admin approval rechecks the verified claimant and evidence without granting access from a phone match',async()=>{const app=fresh();prove(app,'owner',OWNER_PHONE);const pid=await tenantFirst(app);await action(app,'owner','request_owner_verification',claims(app)[0].id);assert.equal((await approval(app,pid,'other')).status,409);app.claims.owner.phoneNumber=TENANT_PHONE;assert.equal((await approval(app,pid)).status,409);assert.equal(app.state.properties[pid].ownerUID,'');});

test('claim endpoints reject unauthenticated callers, unauthorised admin listings and excessive requests',async()=>{const app=fresh();assert.equal((await action(app,null,'discover')).status,401);assert.equal((await route(app,'relationship-links').GET(request('/relationship-links?propertyId=P','tenant'))).status,403);let last;for(let i=0;i<21;i++)last=await action(app,'tenant','discover');assert.equal(last.status,429);});

test('pending relationship creation is transactional with property and tenancy writes',async()=>{const app=fresh();app.env.TEST_DB_WRITE_COLLECTION='relationship_links';const response=await route(app,'properties').POST(request('/properties','tenant','POST',intake));assert.equal(response.status,503);assert.equal(Object.keys(app.state.properties).length,0);assert.equal(Object.keys(app.state.tenants).length,0);assert.equal(claims(app).length,0);owned(app);const tenant=await route(app,'tenants').POST(request('/tenants','owner','POST',{propertyId:'P',ownerUID:'owner',tenants:[{firstName:'A',lastName:'B',email:'tenant@test.invalid',phone:'9123456789'}]}));assert.equal(tenant.status,500);assert.equal(app.state.properties.P.tenants.length,0);assert.equal(Object.keys(app.state.tenants).length,0);});

test('new claims cannot bypass confirmation using property or tenant update payloads',async()=>{const app=fresh();owned(app);prove(app,'tenant',TENANT_PHONE);const claim=await invite(app);const tenant=app.state.properties.P.tenants[0];const direct=await route(app,'tenants/[id]').PUT(request(`/tenants/${claim.tenantId}`,'owner','PUT',{linkConfirmationRequired:false,userUID:'tenant'}),context(claim.tenantId));assert.equal(direct.status,403);const edit=await route(app,'properties/[id]').PUT(request('/properties/P','owner','PUT',{tenants:[{...tenant,userUID:'other',linkConfirmationRequired:false}]}),context('P'));assert.equal(edit.status,409);assert.ok(!app.state.properties.P.tenants[0].userUID);assert.equal(app.state.properties.P.tenants[0].linkConfirmationRequired,true);assert.equal((await route(app,'property-hub').GET(request('/property-hub?propertyId=P','tenant'))).status,403);});

test('duplicate active contacts cannot create duplicate invitations; email identity does not require unique phone contacts',async()=>{const app=fresh();owned(app);prove(app,'tenant',TENANT_PHONE);await invite(app);const duplicate=await route(app,'tenants').POST(request('/tenants','owner','POST',{propertyId:'P',ownerUID:'owner',tenants:[{firstName:'Another',lastName:'Name',email:'another@test.invalid',phone:'+91 9123456789'}]}));assert.equal(duplicate.status,409);assert.equal(Object.keys(app.state.tenants).length,1);assert.equal(claims(app).length,1);const other=fresh();owned(other);prove(other,'tenant',TENANT_PHONE);prove(other,'other',TENANT_PHONE);const ambiguous=await route(other,'tenants').POST(request('/tenants','owner','POST',{propertyId:'P',ownerUID:'owner',tenants:[{firstName:'A',lastName:'B',email:'tenant@test.invalid',phone:'9123456789'}]}));assert.equal(ambiguous.status,200);assert.equal(claims(other).length,1);assert.equal(claims(other)[0].candidateUID,'tenant');assert.equal(Object.keys(other.state.tenants).length,1);});

test('private links and files stay inaccessible after an unconfirmed invitation is deactivated',async()=>{const app=fresh();owned(app);prove(app,'tenant',TENANT_PHONE);const claim=await invite(app);assert.equal((await route(app,'tenants/[id]').DELETE(request(`/tenants/${claim.tenantId}`,'owner','DELETE'),context(claim.tenantId))).status,200);app.state.properties.P.rentalStatus='rented';app.state.properties.P.tenantEmail='tenant@test.invalid';assert.equal((await route(app,'property-hub').GET(request('/property-hub?propertyId=P','tenant'))).status,403);const media=app.load('@/lib/server/services/media'),permissions=app.load('@/lib/server/permissions'),auth=app.load('@/lib/server/auth');const actor=await auth.requireUser(request('/private','tenant'));assert.equal(permissions.isPropertyTenant(actor,media.filePropertyRelationships(app.state.properties.P)),false);assert.equal((await action(app,'tenant','confirm_tenancy',claim.id)).status,409);});

test('relationship notifications use verified Firebase email and skip disabled or unverified recipients',async()=>{const app=fresh();owned(app);prove(app,'tenant',TENANT_PHONE);app.state.users.tenant.email='TENANT@test.invalid';app.claims.tenant.email='tenant@test.invalid';const claim=await invite(app);app.claims.owner={emailVerified:false};assert.equal((await action(app,'tenant','confirm_tenancy',claim.id)).status,200);const emails=Object.values(app.state.email_deliveries).filter(row=>row.eventType==='relationship.tenant_linked');assert.equal(emails.length,1);assert.equal(emails[0].recipientUID,'tenant');assert.equal(emails[0].recipientEmail,'tenant@test.invalid');});

test('owner evidence decisions retain private listing visibility and never reveal ownership data to a phone match',async()=>{const app=fresh();prove(app,'owner',OWNER_PHONE);const pid=await tenantFirst(app);const before=await(await route(app,'properties').GET(request('/properties',null))).json();assert.ok(!(before.properties||[]).some(p=>p.id===pid));await action(app,'owner','request_owner_verification',claims(app)[0].id);const safe=await read(app,'owner');for(const field of ['propertyId','contactE164','ownerUID','tenantId','reportedOwner','phone','address','monthlyRent'])assert.equal(safe.links[0][field],undefined);assert.equal((await approval(app,pid)).status,200);const after=await(await route(app,'properties').GET(request('/properties',null))).json();assert.ok(!(after.properties||[]).some(p=>p.id===pid));});

test('malformed request bodies and unverified email sessions are rejected before claims are read',async()=>{const app=fresh();assert.equal((await route(app,'relationship-links').POST(request('/relationship-links','owner','POST','invalid json'))).status,400);app.claims.owner={email_verified:false,emailVerified:false};assert.equal((await action(app,'owner','discover')).status,403);});

test('property, tenant, discovery, approval and linking transactions read before writes',async()=>{const app=fresh();app.env.TEST_STRICT_TRANSACTIONS=true;prove(app,'owner',OWNER_PHONE);const pid=await tenantFirst(app);await action(app,'owner','discover');assert.equal((await action(app,'owner','request_owner_verification',claims(app)[0].id)).status,200);assert.equal((await approval(app,pid)).status,200);owned(app);prove(app,'tenant',TENANT_PHONE);const claim=await invite(app);assert.equal((await action(app,'tenant','confirm_tenancy',claim.id)).status,200);assert.equal(app.state.tenants[claim.tenantId].userUID,'tenant');});

test('case-insensitive legacy schema aliases cannot assign a tenant UID through update APIs',async()=>{const app=fresh();owned(app);prove(app,'tenant',TENANT_PHONE);const claim=await invite(app);for(const payload of [{UserUID:'tenant'},{userUID:'',UserUID:'tenant'},{OwnerUID:'tenant'},{PropertyId:'other'}]){const changed=await route(app,'tenants/[id]').PUT(request(`/tenants/${claim.tenantId}`,'owner','PUT',payload),context(claim.tenantId));assert.equal(changed.status,403);const edit=await route(app,'properties/[id]').PUT(request('/properties/P','owner','PUT',{tenants:[{...app.state.properties.P.tenants[0],...payload}]}),context('P'));assert.equal(edit.status,409);}assert.ok(!app.state.tenants[claim.tenantId].userUID);assert.equal((await route(app,'property-hub').GET(request('/property-hub?propertyId=P','tenant'))).status,403);});

test('terminal claim history cannot crowd out newly reported properties during discovery',async()=>{const app=fresh();prove(app,'owner',OWNER_PHONE);app.state.relationship_links={};for(let i=0;i<110;i++)app.state.relationship_links[`old-${i}`]={relationship:'owner',propertyId:`historical-${i}`,candidateUID:'owner',contactE164:OWNER_PHONE,status:'linked',createdByUID:'tenant'};const pid=await tenantFirst(app);const discovered=await action(app,'owner','discover');assert.equal(discovered.status,200);const view=await read(app,'owner');assert.ok(view.links.some(row=>row.status==='pending_owner_acceptance'));const current=claims(app).find(row=>row.propertyId===pid);assert.equal(current.candidateUID,'owner');assert.equal(current.status,'pending_owner_acceptance');});
test('more than 100 terminal relationships do not hide an actionable Owner invitation',async()=>{
 const app=fresh();prove(app,'owner',OWNER_PHONE);const pid=await tenantFirst(app,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}}),pending=claims(app)[0];
 for(let i=0;i<110;i++)app.state.relationship_links[`old-${String(i).padStart(3,'0')}`]={id:`old-${i}`,relationship:'owner',propertyId:`historical-${i}`,candidateUID:'owner',contactE164:OWNER_PHONE,status:'linked',createdByUID:'tenant'};
 assert.equal((await action(app,'owner','discover')).status,200);
 const view=await read(app,'owner');assert.ok(view.connections.some(row=>row.id===pending.id&&row.status==='pending_owner_acceptance'));assert.equal(view.truncated,true);
 assert.ok(app.reads.filter(row=>row.collection==='relationship_links'&&row.filters?.some(([field,value])=>field==='status'&&value==='pending_owner_acceptance')).length>0);
 assert.equal(app.state.properties[pid].connectedOwnerUID||'','');
});

test('previously discovered Owner invitation remains acceptable without documentary approval',async()=>{const app=fresh();prove(app,'owner',OWNER_PHONE);const pid=await tenantFirst(app,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}});const claim=claims(app)[0];await read(app,'owner');app.state.relationship_links[claim.id].status='pending_owner_authorization';const row=(await read(app,'owner')).connections.find(item=>item.id===claim.id);assert.equal(row.status,'pending_owner_authorization');assert.equal(row.acceptanceReady,true);assert.equal((await action(app,'owner','accept_owner_connection',claim.id,{expectedVersion:row.version})).status,200);assert.equal(app.state.properties[pid].ownerUID,'');assert.equal(app.state.relationship_links[claim.id].status,'linked');assert.equal((await action(app,'owner','accept_owner_connection',claim.id)).status,200);});
test('legacy accepted Owner remains visible to Tenant without a manual data mutation',async()=>{const app=fresh();prove(app,'owner',OWNER_PHONE);const pid=await tenantFirst(app,{reportedOwner:{...intake.reportedOwner,email:'owner@test.invalid'}}),claim=claims(app)[0];app.state.relationship_links[claim.id].status='pending_admin_verification';app.state.relationship_links[claim.id].confirmedByUID='owner';const before=JSON.stringify(app.state.properties[pid]);const result=await(await route(app,'properties/[id]').GET(request(`/properties/${pid}`,'tenant'),context(pid))).json();assert.equal(result.property.ownerName,'Owner');assert.equal(result.property.ownerEmail,'owner@test.invalid');assert.equal(JSON.stringify(app.state.properties[pid]),before);});
