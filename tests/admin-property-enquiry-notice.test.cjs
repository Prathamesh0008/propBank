const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {isolated,users,properties,request,route}=require('./fixtures/native-server.cjs');

function fixture(overrides={}){
 const app=isolated({users,properties,admin_notifications:{ENQ:{type:'property_enquiry',propertyId:'P',propertyTitle:'Willow Court',propertyListingType:'rent',userId:'tenant',userName:'A Customer',userEmail:'tenant@test.invalid',userPhone:'9876543210',message:'Please share a viewing time.',timestamp:new Date('2026-12-28T08:00:00Z'),...overrides}}});
 return app;
}
async function feed(app,uid='admin'){
 const response=await route(app,'admin/notifications/feed').GET(request('/admin/notifications/feed',uid));
 return {status:response.status,body:await response.json()};
}
test('property enquiry has one compact Admin-only view model and exact enquiry destination',async()=>{
 const app=fixture();const result=await feed(app);assert.equal(result.status,200);
 const row=result.body.items[0];assert.equal(row.destination,'/admin?tab=enquiries&enquiry=ENQ');
 assert.deepEqual(JSON.parse(JSON.stringify(row.enquiry)),{propertyName:'Willow Court',customerName:'A Customer',customerEmail:'tenant@test.invalid',customerEmailVerified:true,customerPhone:'9876543210',purpose:'For Rent',summary:'Please share a viewing time.'});
 assert.equal(app.writes.length,0);
 for(const uid of ['owner','tenant','other'])assert.equal((await feed(app,uid)).status,403);
});
test('missing contacts remain absent; an unverified submitted address is not labelled verified',async()=>{
 const app=fixture({userId:'',userEmail:'',userPhone:'',propertyListingType:'sell',message:'  Viewing   requested  '});
 let row=(await feed(app)).body.items[0];assert.equal(row.enquiry.customerEmail,'');assert.equal(row.enquiry.customerPhone,'');assert.equal(row.enquiry.customerEmailVerified,false);assert.equal(row.enquiry.summary,'Viewing requested');assert.equal(row.enquiry.purpose,'For Sale');
 app.state.admin_notifications.ENQ.userEmail='buyer@example.com';row=(await feed(app)).body.items[0];assert.equal(row.enquiry.customerEmail,'buyer@example.com');assert.equal(row.enquiry.customerEmailVerified,false);
});
test('verified account email wins over an inconsistent saved address',async()=>{
 const app=fixture({userEmail:'other@example.com'});const row=(await feed(app)).body.items[0];
 assert.equal(row.enquiry.customerEmail,'tenant@test.invalid');assert.equal(row.enquiry.customerEmailVerified,true);
});
test('only property enquiry cards hide delivery metadata and internal references',()=>{
 const source=fs.readFileSync('src/features/admin/AdminNotificationFeed.tsx','utf8');
 const start=source.indexOf('</>:n.enquiry?<>');assert.ok(start>=0);const end=source.indexOf('</>:<>',start);assert.ok(end>start);const special=source.slice(start,end);
 assert.match(special,/New Property Enquiry/);assert.match(special,/View Enquiry/);assert.match(special,/formatDisplayDateTime\(n.timestamp,\{timeZone:'Asia\/Kolkata'\}\)/);
 assert.doesNotMatch(special,/emailStatus|Internal reference|propertyId|n.message|n.title/);
 assert.match(source,/void openNotice\(n\)/);assert.match(source,/n.destination/);
});
