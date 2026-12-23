const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {isolated,users,properties,request,route,context}=require('./fixtures/native-server.cjs');

test('Tenant submission retains agreement values through storage and authorized Admin response',async()=>{
  const app=isolated({users,properties});
  const input={propertyTitle:'Fixture apartment',propertyType:'residential',propertyCategory:'residential',structure:'Flat',configuration:'2 BHK',location:'Pune',createdAs:'tenant',unitCondition:'semi-furnished',monthlyRent:'18000',securityDeposit:'45000',paymentDueDate:'5',agreementPeriod:'11',agreementStartDate:'2026-01-01',agreementEndDate:'2026-11-30',noticePeriod:'2',lockInPeriod:'3',reportedOwner:{personName:'Owner',phone:'9876543210'}};
  const saved=await route(app,'properties').POST(request('/properties','tenant','POST',input));
  assert.equal(saved.status,200,await saved.clone().text());
  const id=(await saved.json()).property.id,stored=app.state.properties[id];
  assert.equal(stored.securityDeposit,input.securityDeposit);
  assert.equal(stored.lockInPeriod,input.lockInPeriod);
  assert.equal(stored.tenants[0].securityDeposit,input.securityDeposit);
  const response=await route(app,'properties/[id]').GET(request(`/properties/${id}`,'admin'),context(id));
  assert.equal(response.status,200,await response.clone().text());
  const property=(await response.json()).property;
  assert.equal(property.configuration,'2 BHK');
  assert.equal(property.unitCondition,'semi-furnished');
  assert.equal(property.securityDeposit,'45000');
  const terms=app.load('@/lib/admin-property-display').adminTenantTerms(property,property.tenants[0]);
  assert.equal(terms.securityDeposit,'45000');
  assert.equal(terms.lockInPeriod,'3');
  assert.equal(terms.paymentDueDate,'5');
  assert.equal((await route(app,'properties/[id]').GET(request(`/properties/${id}`,'other'),context(id))).status,404);
});

test('Owner submission keeps type, area and furnishing through Admin response',async()=>{
  const app=isolated({users,properties});
  const payload={propertyTitle:'Owner fixture',propertyType:'residential',propertyCategory:'residential',structure:'Flat',configuration:'3 BHK',location:'Pune',ownerUID:'owner',listingType:'manage',unitCondition:'furnished',carpetArea:'950',carpetAreaUnit:'sq ft',furnishedChecklist:[{id:'bed',name:'Bed',quantity:1,checked:true,category:'bedroom'}]};
  const created=await route(app,'properties').POST(request('/properties','owner','POST',payload));
  assert.equal(created.status,200,await created.clone().text());
  const id=(await created.json()).property.id;
  const response=await route(app,'properties/[id]').GET(request(`/properties/${id}`,'admin'),context(id));
  assert.equal(response.status,200,await response.clone().text());
  const displayed=(await response.json()).property;
  for(const key of ['structure','configuration','unitCondition','carpetArea','carpetAreaUnit'])assert.equal(displayed[key],payload[key]);
  assert.equal(displayed.furnishedChecklist.length,1);
  assert.equal(displayed.furnishedChecklist[0].name,'Bed');
});

test('Admin display uses property agreement only for one current tenancy and keeps legacy gaps explicit',()=>{
  const terms=isolated().load('@/lib/admin-property-display').adminTenantTerms;
  const current={id:'A',isActive:true},past={id:'B',isActive:false};
  const property={tenants:[current,past],securityDeposit:'30000',lockInPeriod:'6',agreementStartDate:'2026-01-01'};
  assert.equal(terms(property,current).securityDeposit,'30000');
  assert.equal(terms(property,past).securityDeposit,undefined);
  assert.equal(terms({...property,tenants:[current,{id:'C',isActive:true}]},current).securityDeposit,undefined);
  assert.equal(terms({...property,tenants:[{...current,securityDeposit:'15000'}]}, {id:'A',isActive:true,securityDeposit:'15000'}).securityDeposit,'15000');
});

test('Admin workspace retains mobile navigation without a duplicate brand header',()=>{
  const view=fs.readFileSync('src/features/admin/AdminPortal.tsx','utf8');
  const css=fs.readFileSync('src/features/admin/AdminPortal.module.css','utf8');
  assert.doesNotMatch(view,/className=\{styles\.appHeader\}/);
  assert.match(view,/aria-controls="admin-navigation"/);
  assert.match(css,/grid-template-columns:216px minmax\(0,1fr\)/);
  assert.match(css,/@media\(max-width:700px\)/);
});
