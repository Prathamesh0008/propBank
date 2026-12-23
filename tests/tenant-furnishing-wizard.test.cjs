const test=require('node:test'),assert=require('node:assert/strict');
const {mount}=require('./fixtures/add-property-dom.cjs');

test('Tenant wizard shows the shared checklist beside Furnished and Semi-furnished, then clears it for Unfurnished',async()=>{
 const app=await mount('tenant','industrial');
 try{
  await app.value(app.control('Property Name'),'Furnishing fixture');
  await app.choose(app.control('Property type'),'Unit');
  await app.value(app.control('Location / address'),'Fixture industrial area');
  const next=()=>[...app.container.querySelectorAll('form button')].find(button=>['Next','Review & Submit'].includes(button.textContent.trim()));
  await app.settle(()=>next().click());
  await app.value(app.control('Agreement period'),'11');
  await app.value(app.control('Agreement start date'),'17/12/2026');
  await app.value(app.control('Payment due day'),'20');
  await app.settle(()=>next().click());
  assert.equal(app.container.querySelector('[data-form-step="3"]').hidden,false);
  const condition=app.control('Unit condition');
  assert.equal(app.container.textContent.includes('Furnishing item checklist'),false);
  await app.choose(condition,'furnished');
  const checklistButton=()=>[...app.container.querySelectorAll('[data-form-step="3"] button')].find(button=>button.textContent.includes('Furnishing item checklist'));
  assert.ok(checklistButton());
  await app.settle(()=>checklistButton().click());
  const item=document.querySelector('button[role="checkbox"]');assert.ok(item);
  await app.settle(()=>item.click());
  await app.settle(()=>[...document.querySelectorAll('button')].find(button=>button.textContent==='Save Checklist').click());
  assert.match(checklistButton().textContent,/1 selected/);
  await app.choose(condition,'semi-furnished');
  assert.match(checklistButton().textContent,/1 selected/);
  await app.choose(condition,'unfurnished');
  assert.equal(checklistButton(),undefined);
  await app.choose(condition,'furnished');
  assert.ok(checklistButton());assert.doesNotMatch(checklistButton().textContent,/selected/);
  await app.settle(()=>checklistButton().click());
  await app.settle(()=>document.querySelector('button[role="checkbox"]').click());
  await app.settle(()=>[...document.querySelectorAll('button')].find(button=>button.textContent==='Save Checklist').click());
  const rent=app.container.querySelector('[data-form-step="3"] [aria-label="Monthly Rent Schedule"] input[min="0.01"]');
  assert.ok(rent);await app.value(rent,'25000');
  await app.settle(()=>next().click());
  assert.equal(app.container.querySelector('[data-form-step="4"]').hidden,false);
  const back=()=>[...app.container.querySelectorAll('form button')].find(button=>button.textContent.trim()==='Back');
  await app.settle(()=>back().click());
  assert.match(checklistButton().textContent,/1 selected/);
  await app.settle(()=>next().click());
  await app.value(app.control('Owner person name'),'Fixture owner');
  await app.value(app.control('Owner contact number'),'9876543210');
  await app.settle(()=>next().click());
  await app.settle(()=>next().click());
  assert.equal(app.container.querySelector('[data-form-step="6"]').hidden,false);
  assert.match(app.container.querySelector('[data-form-step="6"]').textContent,/1 furnishing item/);
  await app.settle(()=>app.container.querySelector('form button[type="submit"]').click());
  const saved=app.calls.find(call=>String(call.url).endsWith('/properties')&&call.init.method==='POST');
  assert.ok(saved);
  const payload=JSON.parse(saved.init.body);
  assert.equal(payload.unitCondition,'furnished');
  assert.equal(payload.furnishedChecklist.length,1);
  assert.equal(payload.furnishedChecklist[0].checked,true);
 }finally{await app.unmount();}
});

test('Residential Tenant reaches Furnished checklist after entering the required address',async()=>{
 const app=await mount('tenant','residential');
 try{
  await app.value(app.control('Property Name'),'Residential fixture');
  await app.choose(app.control('Property type'),'Flat');
  await app.choose(app.control('Residential layout'),'2 BHK');
  await app.value(app.control('Street / Area / Locality'),'Fixture Road');
  await app.value(app.control('City'),'Pune');
  await app.value(app.control('Country'),'India');
  await app.value(app.control('State / Province / Region'),'Maharashtra');
  await app.value(app.control('PIN Code'),'411001');
  const next=()=>[...app.container.querySelectorAll('form button')].find(button=>button.textContent.trim()==='Next');
  await app.settle(()=>next().click());
  await app.value(app.control('Agreement period'),'11');
  await app.value(app.control('Agreement start date'),'17/12/2026');
  await app.value(app.control('Payment due day'),'20');
  await app.settle(()=>next().click());
  assert.equal(app.container.querySelector('[data-form-step="3"]').hidden,false);
  await app.choose(app.control('Unit condition'),'semi-furnished');
  assert.ok([...app.container.querySelectorAll('[data-form-step="3"] button')].some(button=>button.textContent.includes('Furnishing item checklist')));
 }finally{await app.unmount();}
});
