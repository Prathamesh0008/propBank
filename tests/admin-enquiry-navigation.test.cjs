const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {isolated,users,properties,request,route,context}=require('./fixtures/native-server.cjs');

function setup(){
 const notes={};for(let i=0;i<40;i++){const id='E'+String(i).padStart(3,'0');notes[id]={id,type:'property_enquiry',propertyId:'P',propertyTitle:'Willow Court',userName:'Customer '+i,userPhone:'9876543210',userEmail:'customer@test.invalid',message:'Interested in this home',timestamp:new Date('2026-12-28T08:00:00Z'),isRead:false};}
 return isolated({users,properties,admin_notifications:notes});
}
test('notification opens the exact enquiry in the existing Admin tab',async()=>{
 const app=setup(),feed=await route(app,'admin/notifications/feed').GET(request('/admin/notifications/feed','admin'));assert.equal(feed.status,200);
 const items=(await feed.json()).items,notice=items.find(row=>row.id==='E020'),another=items.find(row=>row.id==='E021');assert.ok(notice&&another);assert.equal(notice.destination,'/admin?tab=enquiries&enquiry=E020');assert.equal(another.destination,'/admin?tab=enquiries&enquiry=E021');assert.match(notice.title,/Willow Court/);assert.match(notice.message,/Customer 20/);assert.match(notice.message,/Interested in this home/);
 const source=fs.readFileSync('src/features/admin/AdminPortal.tsx','utf8');assert.match(source,/requestedTab==='enquiries'\)setOfferView\('enquiries'\)/);
});
test('direct enquiry lookup survives refresh and finds records beyond the first page',async()=>{
 const app=setup(),first=await route(app,'enquiries').GET(request('/enquiries','admin'));assert.equal(first.status,200);assert.equal((await first.json()).enquiries.some(row=>row.id==='E039'),false);
 for(let attempt=0;attempt<2;attempt++){const found=await route(app,'enquiries/[id]').GET(request('/enquiries/E039','admin'),context('E039'));assert.equal(found.status,200);const body=await found.json();assert.equal(body.enquiry.id,'E039');assert.equal(body.enquiry.userName,'Customer 39');}
 assert.equal(app.writes.length,0);
});
test('missing and unauthorized direct links reveal no customer details',async()=>{
 const app=setup();for(const uid of ['owner','tenant','other'])assert.equal((await route(app,'enquiries/[id]').GET(request('/enquiries/E039',uid),context('E039'))).status,403);
 assert.equal((await route(app,'enquiries/[id]').GET(request('/enquiries/missing','admin'),context('missing'))).status,404);
 assert.equal((await route(app,'enquiries/[id]').GET(request('/enquiries/bad%2Fid','admin'),context('bad/id'))).status,400);
});
test('Admin saves New, Contacted and Closed without changing broker assignment',async()=>{
 const app=setup(),api=route(app,'enquiries/[id]');for(const [status,version]of [['contacted',0],['closed',1],['new',2]]){const response=await api.PATCH(request('/enquiries/E039','admin','PATCH',{action:'status',status,expectedVersion:version}),context('E039'));assert.equal(response.status,200,await response.clone().text());assert.equal((await response.json()).enquiry.status,status);}
 assert.equal(app.state.enquiry_assignments.E039.brokerUID,'');assert.equal(app.state.enquiry_assignments.E039.history.length,3);
});
test('Admin card uses three statuses and keeps broker controls out of its primary view',()=>{
 const source=fs.readFileSync('src/features/enquiries/EnquiryInbox.tsx','utf8'),card=source.slice(source.indexOf('function AdminEnquiryRow'),source.indexOf('function EnquiryRow'));
 assert.match(card,/adminStatuses/);assert.match(source,/new:'New',contacted:'Contacted',closed:'Closed'/);assert.doesNotMatch(card,/Assigned broker|Save assignment|emailDeliveryStatus|Enquiry \{enquiry.id\}/);
});
