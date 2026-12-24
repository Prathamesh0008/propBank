const {test}=require('node:test'),assert=require('node:assert/strict');
const {isolated,users,properties,request,route}=require('./fixtures/native-server.cjs');
async function setup(){const app=isolated({users:structuredClone(users),properties:{P:{...structuredClone(properties.P),title:'Identified Property',unitNumber:'101',location:'Synthetic Street, Pune',address:'Synthetic Street, Pune',tenants:[],rentalStatus:'available'}},tenants:{}});app.env.TEST_STRICT_TRANSACTIONS='1';app.claims.owner={auth_time:Math.floor(Date.now()/1000)};app.claims.tenant={emailVerified:true,phoneNumber:'+919123456789',phone_number:'+919123456789',auth_time:Math.floor(Date.now()/1000)};const r=await route(app,'tenants').POST(request('/tenants','owner','POST',{propertyId:'P',ownerUID:'owner',tenants:[{firstName:'Tenant',lastName:'Fixture',email:'tenant@test.invalid',phone:'9123456789',monthlyRent:'12000',securityDeposit:'24000',leaseStartDate:'2026-01-01',leaseEndDate:'2026-12-31',paymentDueDate:'5'}]}));assert.equal(r.status,200,await r.clone().text());const claim=Object.values(app.state.relationship_links)[0];app.state.properties.P.expectedRent='99000';app.state.properties.P.monthlyRent='88000';return {app,claim};}
const list=(app,uid)=>route(app,'relationship-links').GET(request('/relationship-links',uid));
const accept=(app,claim,uid='tenant')=>route(app,'relationship-links').POST(request('/relationship-links',uid,'POST',{action:'confirm_tenancy',claimId:claim.id,expectedVersion:claim.version}));
test('verified exact recipient receives only an invitation-scoped property identity and canonical terms',async()=>{
 const {app}=await setup(),r=await list(app,'tenant');assert.equal(r.status,200);const row=(await r.json()).connections[0];assert.equal(row.propertyLabel,'Identified Property / 101');assert.equal(row.acceptanceReady,true);assert.equal(row.review.monthlyRent,'12000');assert.equal(row.review.securityDeposit,'24000');assert.equal(row.review.agreementStartDate,'2026-01-01');assert.equal(row.review.agreementEndDate,'2026-12-31');assert.equal(row.review.paymentDueDate,'5');assert.ok(row.review.address.includes('Synthetic Street'));for(const key of ['candidateUID','ownerUID','tenantId','email','phone'])assert.equal(row.review[key],undefined);assert.equal((await route(app,'property-hub').GET(request('/property-hub?propertyId=P','tenant'))).status,403);
});
test('wrong and unverified identities cannot read preview or accept another invitation',async()=>{
 const {app,claim}=await setup();assert.equal((await (await list(app,'other')).json()).connections.length,0);assert.equal((await accept(app,claim,'other')).status,403);app.claims.tenant.emailVerified=false;app.claims.tenant.email_verified=false;assert.equal((await list(app,'tenant')).status,403);assert.equal((await accept(app,claim)).status,403);
});
test('expired invitations contain no preview and cannot be accepted',async()=>{
 const {app,claim}=await setup();app.state.relationship_links[claim.id].expiresAt=new Date(0);const row=(await (await list(app,'tenant')).json()).connections[0];assert.equal(row.status,'expired');assert.equal(row.review,undefined);assert.equal(row.acceptanceReady,false);assert.equal((await accept(app,claim)).status,409);
});
test('missing property identity disables preview acceptance server-side without changing tenant records',async()=>{
 const {app,claim}=await setup();app.state.properties.P.title='';app.state.properties.P.buildingName='';const before=JSON.stringify(app.state.tenants);const row=(await (await list(app,'tenant')).json()).connections[0];assert.equal(row.acceptanceReady,false);assert.equal((await accept(app,claim)).status,409);assert.equal(JSON.stringify(app.state.tenants),before);const reject=await route(app,'relationship-links').POST(request('/relationship-links','tenant','POST',{action:'reject',claimId:claim.id,expectedVersion:claim.version}));assert.equal(reject.status,200);
});
test('mismatched canonical tenancy or missing owner authorization cannot disclose terms or bypass acceptance checks',async()=>{
 for(const tamper of [(app,claim)=>app.state.tenants[claim.tenantId].propertyId='OTHER',(app,claim)=>app.state.relationship_links[claim.id].authorizedByUID='other']){const {app,claim}=await setup();tamper(app,claim);const row=(await (await list(app,'tenant')).json()).connections[0];assert.equal(row.review,undefined);assert.equal(row.acceptanceReady,false);assert.equal((await accept(app,claim)).status,409);assert.ok(!app.state.tenants[claim.tenantId].userUID);}
});
test('valid acceptance still links only the exact canonical tenant and property',async()=>{
 const {app,claim}=await setup();assert.equal((await accept(app,claim)).status,200);assert.equal(app.state.tenants[claim.tenantId].userUID,'tenant');assert.equal(app.state.properties.P.tenants[0].userUID,'tenant');assert.equal(Object.keys(app.state.properties).length,1);
});

test('missing and ambiguous canonical terms are omitted without a listing-price fallback',async()=>{
 const {app,claim}=await setup();delete app.state.tenants[claim.tenantId].monthlyRent;app.state.tenants[claim.tenantId].securityDeposit='';app.state.properties.P.tenants.push({id:'OTHER',isActive:true});const row=(await (await list(app,'tenant')).json()).connections[0];assert.equal(row.acceptanceReady,true);assert.equal(row.review.monthlyRent,undefined);assert.equal(row.review.securityDeposit,undefined);assert.equal(row.reviewNotice,'Review the property and tenant before accepting this connection. Documentary ownership verification remains separate.');
});

test('legacy canonical records use their authoritative document ID when redundant stored id is absent',async()=>{
 const {app,claim}=await setup();delete app.state.tenants[claim.tenantId].id;const row=(await (await list(app,'tenant')).json()).connections[0];assert.equal(row.acceptanceReady,true);assert.equal(row.review.monthlyRent,'12000');assert.equal((await accept(app,claim)).status,200);
});
