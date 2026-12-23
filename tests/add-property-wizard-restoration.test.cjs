const test=require('node:test'),assert=require('node:assert/strict');
const {mount}=require('./fixtures/add-property-dom.cjs');

for(const role of ['owner','tenant'])test(`${role} wizard keeps Property Name through Next and Back`,async()=>{
 const app=await mount(role,'industrial');
 try{
  assert.equal(app.container.querySelectorAll('[data-form-step]').length,6);
  const title=app.control('Property Name');await app.type(title,'Wizard fixture');
  await app.choose(app.control('Property type'),'Unit');
  if(role==='tenant')await app.value(app.control('Location / address'),'Fixture industrial area');
  const next=()=>[...app.container.querySelectorAll('button')].find(button=>button.textContent.trim()==='Next');
  assert.ok(next());await app.settle(()=>next().click());
  assert.equal(app.container.querySelector('[data-form-step="2"]').hidden,false);
  const back=[...app.container.querySelectorAll('form button')].find(button=>button.textContent.trim()==='Back');
  assert.ok(back);await app.settle(()=>back.click());
  assert.equal(app.container.querySelector('[data-form-step="1"]').hidden,false);
  assert.equal(app.control('Property Name').value,'Wizard fixture');
  assert.equal(app.container.querySelectorAll('section[id^="property-section-"]').length,0);
 }finally{await app.unmount();}
});
