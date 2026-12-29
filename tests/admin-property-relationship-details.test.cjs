const {test}=require('node:test');
const assert=require('node:assert/strict');
const {isolated,users,request,route,context}=require('./fixtures/native-server.cjs');

function setup(){
  const tenant={id:'T',propertyId:'P',userUID:'tenant',connectedOwnerUID:'owner',isActive:true,linkConfirmationRequired:false,monthlyRent:'25000'};
  const property={id:'P',title:'Bai Poja',createdAs:'tenant',submittedByUID:'tenant',ownerUID:'',connectedOwnerUID:'owner',connectedOwnerAt:new Date('2026-12-20'),relationshipHistory:[{action:'owner_connection_accepted',actorUID:'owner'}],ownershipVerification:'pending',moderationStatus:'private_management',listingType:'manage',isActive:true,status:'active',rentalStatus:'rented',tenants:[{...tenant,email:'',phone:''}]};
  const ownerLink={relationship:'owner',propertyId:'P',createdByUID:'tenant',candidateUID:'owner',confirmedByUID:'owner',recipientEmailNormalized:'owner@test.invalid',status:'linked',createdAt:new Date('2026-12-19')};
  return isolated({users:structuredClone(users),properties:{P:property},tenants:{T:tenant},relationship_links:{L:ownerLink}});
}
async function detail(app,uid='admin'){
  const response=await route(app,'properties/[id]').GET(request('/properties/P',uid),context('P'));
  return {status:response.status,body:await response.json()};
}

test('Admin sees active tenancy occupancy, verified account contact and accepted connection separately from evidence',async()=>{
  const app=setup();const {status,body}=await detail(app);assert.equal(status,200);
  const p=body.property;assert.equal(p.adminOccupancy,'Occupied / Rented');assert.equal(p.adminOwnerConnectionStatus,'Accepted');assert.equal(p.ownershipVerification,'pending');
  assert.equal(p.adminTenants.length,1);assert.equal(p.adminTenants[0].name,'Tenant');assert.equal(p.adminTenants[0].email,'tenant@test.invalid');assert.equal(p.adminTenants[0].phone,'+919123456782');
  assert.equal(app.writes.length,0);
});
test('Tenant-created self-submitted tenancy without an invitation flag is occupied and uses account phone',async()=>{
  const app=setup();delete app.state.tenants.T.linkConfirmationRequired;delete app.state.properties.P.tenants[0].linkConfirmationRequired;
  const {body}=await detail(app);assert.equal(body.property.adminOccupancy,'Occupied / Rented');
  assert.equal(body.property.adminTenants.length,1);assert.equal(body.property.adminTenants[0].phone,'+919123456782');
  assert.equal(body.property.ownerPhone,users.owner.phoneNumber);
  assert.equal(app.writes.length,0);
});
test('Owner acceptance alone cannot turn a pending or mismatched tenancy into occupied',async()=>{
  const pending=setup();pending.state.tenants.T.linkConfirmationRequired=true;
  let result=await detail(pending);assert.equal(result.body.property.adminOwnerConnectionStatus,'Accepted');assert.equal(result.body.property.adminOccupancy,'Unknown');assert.equal(result.body.property.adminTenants.length,0);
  const mismatch=setup();mismatch.state.properties.P.tenants[0].userUID='other';
  result=await detail(mismatch);assert.equal(result.body.property.adminOccupancy,'Unknown');assert.equal(result.body.property.adminTenants.length,0);
});
test('Authoritative active tenancy remains visible when an older property lacks its embedded copy',async()=>{
  const app=setup();app.state.properties.P.tenants=[];delete app.state.tenants.T.linkConfirmationRequired;
  const {body}=await detail(app);assert.equal(body.property.adminOccupancy,'Occupied / Rented');assert.equal(body.property.adminTenants[0].phone,'+919123456782');
});
test('Missing or unverified account contact is not invented',async()=>{
  const app=setup();app.claims.tenant={emailVerified:false};app.state.users.tenant.phoneNumber='';
  const {body}=await detail(app);assert.equal(body.property.adminOccupancy,'Occupied / Rented');assert.equal(body.property.adminTenants[0].email,'');assert.equal(body.property.adminTenants[0].phone,'');
});
test('Admin uses a recorded canonical tenant phone when the account has none',async()=>{
  const app=setup();app.state.users.tenant.phoneNumber='';app.state.tenants.T.phoneE164='+919876543299';
  const {body}=await detail(app);assert.equal(body.property.adminTenants[0].phone,'+919876543299');
});
test('Revoked Owner connection does not erase the independently active tenancy',async()=>{
  const app=setup();app.state.relationship_links.L.status='revoked';
  const {body}=await detail(app);assert.equal(body.property.adminOwnerConnectionStatus,'Revoked');assert.equal(body.property.ownerPhone,'');assert.equal(body.property.adminOccupancy,'Occupied / Rented');assert.equal(body.property.adminTenants.length,1);
});
test('Rejected connection stays rejected and vacant is shown only for an explicitly available property',async()=>{
  const app=setup();app.state.relationship_links.L.status='rejected';
  let result=await detail(app);assert.equal(result.body.property.adminOwnerConnectionStatus,'Rejected');assert.equal(result.body.property.adminOccupancy,'Occupied / Rented');
  app.state.tenants={};app.state.properties.P.tenants=[];app.state.properties.P.rentalStatus='available';
  result=await detail(app);assert.equal(result.body.property.adminOccupancy,'Vacant');
});
test('Owner-created property retains active tenancy display and no Tenant-created connection status',async()=>{
  const app=setup();const p=app.state.properties.P,t=app.state.tenants.T;
  p.createdAs='owner';p.ownerUID='owner';p.connectedOwnerUID='';t.ownerUID='owner';
  const {body}=await detail(app);assert.equal(body.property.adminOccupancy,'Occupied / Rented');assert.equal(body.property.adminOwnerConnectionStatus,'');assert.equal(body.property.adminTenants[0].email,'tenant@test.invalid');
});
test('Admin-only detail fields do not appear in authorized non-Admin response',async()=>{
  const app=setup();const {status,body}=await detail(app,'owner');assert.equal(status,200);assert.equal(body.property.adminTenants,undefined);assert.equal(body.property.adminOccupancy,undefined);assert.equal(body.property.adminOwnerConnectionStatus,undefined);
  const outsider=await detail(app,'other');assert.equal(outsider.status,403);assert.equal(outsider.body.property,undefined);
});
