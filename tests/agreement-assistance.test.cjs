const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {isolated,users,properties,request,route}=require('./fixtures/native-server.cjs');
const key='assistance-request-0001';
const post=(app,uid,idempotencyKey=key,extra={})=>route(app,'agreements/renewal-assistance').POST(request('/agreements/renewal-assistance',uid,'POST',{propertyId:'P',idempotencyKey,...extra}));
const setup=()=>isolated({
 users:structuredClone(users),
 properties:{P:{...structuredClone(properties.P),title:'Palm Beach',unitNumber:'A-1204',agreementStartDate:'2026-01-01',agreementEndDate:'2026-12-31',agreementStatus:'active'}},
 tenants:{T:{...structuredClone(properties.P.tenants[0]),id:'T',propertyId:'P',ownerUID:'owner',userUID:'tenant',isActive:true,linkConfirmationRequired:false}},
});

for(const uid of ['owner','tenant'])test(`agreement assistance: authorized ${uid} submission stores an Admin notice and stages only Admin email`,async()=>{
 const app=setup(),response=await post(app,uid),result=await response.json();
 assert.equal(response.status,201);
 assert.equal(result.message,'Your request has been sent to Admin.');
 const notices=Object.values(app.state.admin_notifications).filter(row=>row.type==='agreement_renewal_assistance');
 assert.equal(notices.length,1);
 const notice=notices[0];
 assert.equal(notice.title,'Agreement Renewal Assistance');
 assert.equal(notice.propertyId,'P');
 assert.equal(notice.requesterRole,uid==='owner'?'Owner':'Tenant');
 assert.equal(notice.sourcePage,'Agreement Renewal');
 assert.equal(notice.sourceRoute,'/renew-agreement/P');
 assert.match(notice.message,/Account UID:/);
 assert.match(notice.message,/Submitted:/);
 assert.equal(notice.isRead,false);
 assert.equal(Object.values(app.state.admin_notifications).some(row=>row.type==='internal_rate_limit'||row.participantReminder===true),false);
 const deliveries=Object.values(app.state.email_deliveries).filter(row=>row.eventType==='agreement.renewal_assistance');
 assert.equal(deliveries.length,1);
 assert.equal(deliveries[0].recipientRole,'admin');
 assert.equal(deliveries[0].recipientEmail,'admin@test.invalid');
 assert.equal(deliveries[0].propertyId,'P');
 assert.match(deliveries[0].subject,/Agreement Renewal Assistance – P/);
 assert.match(deliveries[0].html,/A user has requested assistance from the Agreement Renewal page\./);
 assert.match(deliveries[0].html,/Palm Beach/);
 assert.match(deliveries[0].html,/A-1204/);
 assert.match(deliveries[0].html,/Account UID/);
 assert.match(deliveries[0].html,/Source route/);
 assert.match(deliveries[0].html,/Review property details/);
 assert.match(deliveries[0].html,/admin\?tab=properties&amp;propertyId=P/);
 assert.match(deliveries[0].html,/Please review this request and contact the user regarding their agreement renewal\./);
 assert.equal(Object.values(app.state.email_deliveries).some(row=>row.recipientUID==='owner'||row.recipientUID==='tenant'),false);
 const feedResponse=await route(app,'admin/notifications/feed').GET(request('/admin/notifications/feed','admin'));
 const feed=await feedResponse.json();
 assert.equal(feedResponse.status,200);
 assert.equal(feed.unreadCount,1);
 assert.equal(feed.items.length,1);
 assert.equal(feed.items[0].title,'Agreement Renewal Assistance');
 assert.match(feed.items[0].message,/Account UID:/);
 assert.match(feed.items[0].message,/Source page: Agreement Renewal/);
 assert.equal(feed.items[0].destination,'/admin?tab=properties&propertyId=P');
 assert.equal(app.state.properties.P.agreementStatus,'active');
 assert.equal(app.state.properties.P.agreementRequest,undefined);
});

test('agreement assistance: contact remains available when renewal eligibility and agreement dates are missing',async()=>{
 const app=setup();
 app.state.properties.P.agreementStatus='terminated';
 delete app.state.properties.P.agreementStartDate;
 delete app.state.properties.P.agreementEndDate;
 const response=await post(app,'tenant'),result=await response.json();
 assert.equal(response.status,201);
 assert.equal(result.emailStatus,'pending');
 const email=Object.values(app.state.email_deliveries).find(row=>row.eventType==='agreement.renewal_assistance');
 assert.match(email.text,/Current agreement start date: Not provided/);
 assert.match(email.text,/Current agreement expiry date: Not provided/);
});

test('agreement assistance: HTML escapes user-controlled account and property content',async()=>{
 const app=setup();
 app.state.users.owner.name='<img src=x onerror=alert(1)>';
 app.state.properties.P.title='<script>alert(1)</script>';
 assert.equal((await post(app,'owner')).status,201);
 const email=Object.values(app.state.email_deliveries).find(row=>row.eventType==='agreement.renewal_assistance');
 assert.doesNotMatch(email.html,/<script>|<img src=x/);
 assert.match(email.html,/&lt;script&gt;/);
 assert.match(email.html,/&lt;img src=x/);
});

test('agreement assistance: unauthorized accounts and forged client details are rejected',async()=>{
 const app=setup();
 assert.equal((await post(app,'other')).status,403);
 assert.equal((await post(app,'admin')).status,403);
 assert.equal((await post(app,'owner','assistance-request-0002',{userName:'Forged',userEmail:'forged@test.invalid'})).status,400);
 assert.equal(Object.values(app.state.admin_notifications||{}).filter(row=>row.type==='agreement_renewal_assistance').length,0);
 assert.equal(Object.values(app.state.email_deliveries||{}).filter(row=>row.eventType==='agreement.renewal_assistance').length,0);
});

test('agreement assistance: idempotency prevents duplicate notices and email staging',async()=>{
 const app=setup(),first=await post(app,'owner'),firstResult=await first.json();
 const delivery=Object.values(app.state.email_deliveries).find(row=>row.eventType==='agreement.renewal_assistance');
 delivery.status='failed';
 const duplicate=await post(app,'owner'),duplicateResult=await duplicate.json();
 assert.equal(first.status,201);
 assert.equal(duplicate.status,200);
 assert.equal(duplicateResult.duplicate,true);
 assert.equal(duplicateResult.requestReference,firstResult.requestReference);
 assert.equal(duplicateResult.emailStatus,'failed');
 assert.equal(Object.values(app.state.admin_notifications).filter(row=>row.type==='agreement_renewal_assistance').length,1);
 assert.equal(Object.values(app.state.email_deliveries).filter(row=>row.eventType==='agreement.renewal_assistance').length,1);
});

test('agreement assistance: rolling throttle is property-scoped and same-key retries are exempt',async()=>{
 const app=setup(),limiter=app.load('@/lib/server/services/relationship-links');
 const originalNow=Date.now;let now=Date.now();
 Date.now=()=>now;
 try{
  const throttle=(action,key)=>limiter.throttleRelationshipAction('owner',action,1,{windowMs:60000,idempotencyKey:key});
  await throttle('agreement-renewal-assistance:P','a'.repeat(64));
  now+=30000;
  await throttle('agreement-renewal-assistance:P','a'.repeat(64));
  await assert.rejects(throttle('agreement-renewal-assistance:P','b'.repeat(64)),error=>error.status===429);
  await throttle('agreement-renewal-assistance:Q','c'.repeat(64));
  now+=30000;
  await throttle('agreement-renewal-assistance:P','b'.repeat(64));
 }finally{Date.now=originalNow;}
});

test('agreement assistance: server throttle and outbox write are atomic with the notification',async()=>{
 const app=setup();
 assert.equal((await post(app,'owner','assistance-request-0001')).status,201);
 assert.equal((await post(app,'owner','assistance-request-0002')).status,429);
 assert.equal(Object.values(app.state.admin_notifications).filter(row=>row.type==='agreement_renewal_assistance').length,1);
 assert.equal(Object.values(app.state.admin_notifications).some(row=>row.type==='internal_rate_limit'||row.participantReminder===true),false);
 assert.equal(Object.values(app.state.relationship_link_limits||{}).length,1);
 const failed=setup();failed.env.TEST_DB_WRITE_COLLECTION='email_deliveries';
 assert.equal((await post(failed,'owner')).status,500);
 assert.equal(Object.values(failed.state.admin_notifications||{}).filter(row=>row.type==='agreement_renewal_assistance').length,0);
 assert.equal(Object.values(failed.state.email_deliveries||{}).length,0);
});

test('agreement assistance UI keeps renewal primary and limits Contact Admin to member renewal UI',()=>{
 const source=fs.readFileSync(path.resolve('src/features/services/AgreementWorkflow.tsx'),'utf8').replace(/\r\n/g,'\n');
 assert.ok(source.includes('Request Renewal</Button>}\n              {canContactAdmin&&contactButton}'));
 assert.ok(source.includes('variant="outline" disabled={contactBusy} onClick={()=>void contactAdmin()}>{contactBusy?\'Sending...\':\'Contact Admin\'}</Button>'));
 assert.ok(source.includes('Your request has been sent to Admin.'));
 assert.ok(source.includes('Admin email delivery is queued and may still be processing.'));
 assert.ok(source.includes('property.ownerUID===user.uid||property.userRole===\'tenant\''));
});
