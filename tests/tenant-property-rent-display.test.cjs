const {test}=require('node:test');
const assert=require('node:assert/strict');
const {isolated,users,request,route}=require('./fixtures/native-server.cjs');

const month=new Date();
const start=`${month.getUTCFullYear()-1}-01-01`;
const end=`${month.getUTCFullYear()+1}-12-31`;
const seed=()=>isolated({users:structuredClone(users),properties:{},tenants:{}});
const pricing=app=>app.load('@/lib/property-presentation').tenantPropertyPricing;
const memberRent=app=>app.load('@/lib/property-presentation').memberPropertyRent;
async function tenantProperty(app){
  const response=await route(app,'properties').POST(request('/properties','tenant','POST',{propertyTitle:'Tenant home',propertyType:'residential',structure:'Apartment',configuration:'2 BHK',location:'Fixture address',createdAs:'tenant',reportedOwner:{personName:'Owner',phone:'9876543210',email:'owner@test.invalid'},monthlyRent:'25000',securityDeposit:'50000',paymentDueDate:'5',agreementPeriod:'12',agreementStartDate:start,agreementEndDate:end,tenantFirstName:'Tenant'}));
  assert.equal(response.status,200,await response.clone().text());
  return (await response.json()).property.id;
}
async function card(app){const response=await route(app,'properties').GET(request('/properties?ownerUID=tenant','tenant'));assert.equal(response.status,200,await response.clone().text());return (await response.json()).properties[0];}
async function ownerCard(app){const response=await route(app,'properties').GET(request('/properties?ownerUID=owner','owner'));assert.equal(response.status,200,await response.clone().text());return (await response.json()).properties?.[0];}

test('tenant card projects authorized canonical contractual rent and independent Owner states',async()=>{
  const app=seed(),id=await tenantProperty(app),property=app.state.properties[id];
  const row=await card(app);
  assert.equal(row.tenantContractualRent,'25000');
  assert.equal(memberRent(app)(row).label,'Current contractual monthly rent');
  assert.equal(pricing(app)(row).amount,25000);
  assert.equal(pricing(app)(row).label,'Current contractual monthly rent');
  assert.equal(row.ownershipVerification,'pending');
  assert.notEqual(row.ownerConnectionStatus,'connected');
  const tenancy=Object.values(app.state.tenants).find(t=>t.propertyId===id);
  assert.ok(tenancy);
  tenancy.monthlyRent='31000';property.tenants[0].monthlyRent='25000';
  const updated=await card(app);
  assert.equal(updated.tenantContractualRent,'31000');
  assert.equal(property.monthlyRent,'25000');
});

test('tenant card uses expected rent only as expected and hides missing amounts',async()=>{
  const app=seed(),id=await tenantProperty(app),property=app.state.properties[id],tenancy=Object.values(app.state.tenants).find(t=>t.propertyId===id);
  tenancy.monthlyRent='';property.monthlyRent='';property.tenants[0].monthlyRent='';
  property.expectedRent='18000';
  const expected=await card(app);
  assert.equal(expected.tenantContractualRent,null);
  assert.equal(pricing(app)(expected).amount,18000);
  assert.equal(pricing(app)(expected).label,'Expected monthly rent');
  property.expectedRent='';
  assert.equal(pricing(app)(await card(app)),null);
});

test('accepted Owner connection remains distinct from pending ownership verification',async()=>{
  const app=seed();app.claims.owner={emailVerified:true,phoneNumber:'+919876543210',phone_number:'+919876543210'};
  const id=await tenantProperty(app),claim=Object.values(app.state.relationship_links).find(link=>link.propertyId===id);
  assert.ok(claim);
  const acceptance=await route(app,'relationship-links').POST(request('/relationship-links','owner','POST',{action:'accept_owner_connection',claimId:claim.id}));
  assert.equal(acceptance.status,200,await acceptance.clone().text());
  const row=await card(app);
  assert.equal(row.ownerConnectionStatus,'connected');
  assert.equal(row.ownershipVerification,'pending');
  assert.equal(app.state.properties[id].ownerUID,'');
  assert.equal(app.state.relationship_links[claim.id].status,'linked');
  const availability=await route(app,'rent-payments').GET(request(`/rent-payments?propertyId=${id}&availability=1`,'tenant'));
  assert.equal(availability.status,200);
  assert.notEqual((await availability.json()).reason,'Owner acceptance needs review.');
});

test('missing linked invitation reports a connection record issue without enabling payment',async()=>{
  const app=seed();app.claims.owner={emailVerified:true,phoneNumber:'+919876543210',phone_number:'+919876543210'};
  const id=await tenantProperty(app),claim=Object.values(app.state.relationship_links).find(link=>link.propertyId===id);
  assert.equal((await route(app,'relationship-links').POST(request('/relationship-links','owner','POST',{action:'accept_owner_connection',claimId:claim.id}))).status,200);
  delete app.state.relationship_links[claim.id];
  const response=await route(app,'rent-payments').GET(request(`/rent-payments?propertyId=${id}&availability=1`,'tenant'));
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.reason,'Owner connection record needs review.');
  assert.equal(result.current.canReport,false);
  assert.equal(result.canReport,false);
});

test('Owner and Tenant see the same future agreed rent without activating payments',async()=>{
  const app=seed();app.claims.owner={emailVerified:true,phoneNumber:'+919876543210',phone_number:'+919876543210'};
  const id=await tenantProperty(app),claim=Object.values(app.state.relationship_links).find(link=>link.propertyId===id);
  assert.equal((await route(app,'relationship-links').POST(request('/relationship-links','owner','POST',{action:'accept_owner_connection',claimId:claim.id}))).status,200);
  const property=app.state.properties[id],tenancy=Object.values(app.state.tenants).find(t=>t.propertyId===id);
  const schedule=[{year:'1st Year',months:'11',amount:'12344.98',fromDate:'2030-01-01',toDate:'2030-11-30'}];
  Object.assign(property,{monthlyRent:'12344.98',agreementStartDate:'2030-01-01',agreementEndDate:'2030-11-30',rentSchedule:schedule});
  Object.assign(property.tenants[0],{monthlyRent:'12344.98',leaseStartDate:'2030-01-01',leaseEndDate:'2030-11-30',rentSchedule:schedule});
  Object.assign(tenancy,{monthlyRent:'12344.98',leaseStartDate:'2030-01-01',leaseEndDate:'2030-11-30',rentSchedule:schedule});
  const tenant=await card(app),owner=await ownerCard(app);
  assert.equal(memberRent(app)(tenant,'2026-12-31').label,'Agreed monthly rent');
  assert.equal(memberRent(app)(owner,'2026-12-31').label,'Agreed monthly rent');
  assert.equal(memberRent(app)(tenant,'2026-12-31').amount,12344.98);
  assert.equal(memberRent(app)(owner,'2026-12-31').amount,12344.98);
  assert.equal(tenant.ownershipVerification,'pending');
  assert.equal(owner.ownerConnectionStatus,'connected');
  const unauthorized=await route(app,'properties').GET(request('/properties?ownerUID=other','other'));
  assert.equal((await unauthorized.json()).properties?.some(p=>p.id===id)??false,false);
});

test('shared member rent labels current, undated, expected and missing amounts',()=>{
  const app=seed(),read=memberRent(app),day='2026-12-31';
  assert.equal(read({cardRentTerms:{amount:'25000',agreementStartDate:'2026-01-01',agreementEndDate:'2027-01-01'}},day).label,'Current contractual monthly rent');
  assert.equal(read({cardRentTerms:{amount:'25000',agreementStartDate:null,agreementEndDate:null}},day).label,'Recorded contractual monthly rent');
  assert.equal(read({expectedRent:'18000'},day).label,'Expected monthly rent');
  assert.equal(read({expectedRent:'18000'},day).amount,18000);
  assert.equal(read({expectedRent:'0'},day),null);
  assert.equal(read({},day),null);
});

test('authorized undated tenancy shows recorded contractual rent without implying active dates',async()=>{
  const app=seed(),id=await tenantProperty(app),property=app.state.properties[id],tenancy=Object.values(app.state.tenants).find(t=>t.propertyId===id);
  Object.assign(property,{agreementStartDate:'',agreementEndDate:'',rentSchedule:[]});
  Object.assign(property.tenants[0],{leaseStartDate:'',leaseEndDate:'',rentSchedule:[]});
  Object.assign(tenancy,{leaseStartDate:'',leaseEndDate:'',rentSchedule:[]});
  const row=await card(app);
  assert.equal(memberRent(app)(row).amount,25000);
  assert.equal(memberRent(app)(row).label,'Recorded contractual monthly rent');
});
