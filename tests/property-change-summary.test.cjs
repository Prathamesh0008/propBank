const {test}=require('node:test'),assert=require('node:assert/strict');
const {isolated,users,properties,request,route,context}=require('./fixtures/native-server.cjs');
const summary=()=>isolated().load('@/lib/server/services/property-change-summary');
test('single and multiple edits show human-readable old and new values',()=>{
 const {propertyChangeSummary,propertyChangesText}=summary(),result=propertyChangeSummary({title:'Old',expectedRent:'25000'},{title:'New',expectedRent:'30000'}),text=propertyChangesText(result);
 assert.equal(result.length,2);assert.match(text,/Property name: Old → New/);assert.match(text,/₹25,000 → ₹30,000/);
});
test('unchanged and representation-only edits do not invent changes',()=>{
 const {propertyChangeSummary,propertyChangesText}=summary();assert.equal(propertyChangeSummary({expectedRent:25000},{expectedRent:'25000'}).length,0);assert.match(propertyChangesText([]),/No reportable/);
});
test('nested edits report individual safe fields and exclude private data',()=>{
 const {propertyChangeSummary,propertyChangesText}=summary(),before={preLeased:{monthlyRentalIncome:10000,existingTenant:{name:'PRIVATE A'}},ownerEmail:'secret@test.invalid',updatedAt:'old'},after={preLeased:{monthlyRentalIncome:12000,existingTenant:{name:'PRIVATE B'}},ownerEmail:'other@test.invalid',updatedAt:'new'};
 const text=propertyChangesText(propertyChangeSummary(before,after));assert.match(text,/Pre-leased monthly rent: ₹10,000 → ₹12,000/);assert.doesNotMatch(text,/PRIVATE|test.invalid|updatedAt/);
});
test('added and removed fields are clear',()=>{const {propertyChangeSummary,propertyChangesText}=summary();const text=propertyChangesText(propertyChangeSummary({title:'Old'},{configuration:'2 BHK'}));assert.match(text,/Old → Not recorded/);assert.match(text,/Not recorded → 2 BHK/);});
test('transactional consecutive updates use the immediately preceding saved value',async()=>{
 const app=isolated({users,properties:{P:{...properties.P,title:'Original',tenants:[],rentalStatus:'available',moderationStatus:'pending_review'}}});app.env.TEST_STRICT_TRANSACTIONS='1';
 for(const title of ['First','Second']){const response=await route(app,'properties/[id]').PATCH(request('/properties/P','owner','PATCH',{title}),context('P'));assert.equal(response.status,200,await response.clone().text());}
 const messages=Object.values(app.state.admin_notifications||{}).map(row=>row.message||'').join('\n');assert.match(messages,/Original → First/);assert.match(messages,/First → Second/);
 await app.flush();const email=JSON.stringify(app.state.email_deliveries);assert.match(email,/Original → First/);assert.match(email,/First → Second/);
});
test('concurrent edits report the values actually serialized by the transaction',async()=>{
 const app=isolated({users,properties:{P:{...properties.P,title:'Original',tenants:[],rentalStatus:'available',moderationStatus:'pending_review'}}});app.env.TEST_STRICT_TRANSACTIONS='1';
 const responses=await Promise.all(['First','Second'].map(title=>route(app,'properties/[id]').PATCH(request('/properties/P','owner','PATCH',{title}),context('P'))));assert.deepEqual(responses.map(r=>r.status),[200,200]);
 const messages=Object.values(app.state.admin_notifications||{}).map(row=>row.message||'').join('\n');assert.match(messages,/Original → First/);assert.match(messages,/First → Second/);
});
test('an approved listing resubmitted for moderation carries the same summary in the notice and email',async()=>{
 const app=isolated({users,properties:{P:{...properties.P,title:'Original',tenants:[],rentalStatus:'available',moderationStatus:'approved'}}});app.env.TEST_STRICT_TRANSACTIONS='1';
 const response=await route(app,'properties/[id]').PATCH(request('/properties/P','owner','PATCH',{title:'Revised'}),context('P'));assert.equal(response.status,200,await response.clone().text());
 assert.match(JSON.stringify(app.state.admin_notifications),/Original → Revised/);assert.match(JSON.stringify(app.state.email_deliveries),/Original → Revised/);
});
