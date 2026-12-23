const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mount}=require('./fixtures/add-property-dom.cjs');

for(const role of ['owner','tenant'])test(`${role}: slow Property Name typing survives settled validation before and after required errors`,async()=>{
 const app=await mount(role),name=app.control('Property Name');
 const seen=[];const subscription=role==='owner'?app.state.form.watch((values,info)=>{if(info.name==='propertyTitle')seen.push(values.propertyTitle);}):null;
 try{
  const typeSlowly=async text=>{
   name.focus();let expected='';const validations=app.state.validationCalls?.length;
   for(const char of text){
    expected+=char;
    await app.value(name,expected);
    // Deliberately let all effects and asynchronous validation settle between
    // real DOM input events. This is test pacing, never a production delay.
    await app.settle(()=>new Promise(resolve=>setTimeout(resolve,500)));
    assert.equal(name.value,expected,'a settled render must retain every character');
    assert.equal(app.control('Property Name'),name,'the input must not remount');
    assert.equal(document.activeElement,name,'focus must not move to another field');
    if(role==='owner'){assert.equal(app.state.form.getValues('propertyTitle'),expected,'Controller must hold the visible value');assert.equal(app.state.validationCalls.length,validations,'title typing must not invoke asynchronous schema validation');}
   }
  };
  await typeSlowly('Shree Sai Nivas');
  await app.value(name,'');
  if(role==='owner')await app.settle(()=>app.state.form.trigger('propertyTitle'));
  else await app.settle(()=>name.checkValidity());
  assert.equal(name.getAttribute('aria-invalid'),'true','the required error must be present before recovery');
  if(role==='owner')assert.ok(app.container.textContent.includes('Property title is required'));
  await typeSlowly('Kaveri Heights');
  assert.notEqual(name.getAttribute('aria-invalid'),'true');
  assert.ok(!app.container.textContent.includes('Property title is required'));
  assert.ok(!app.errors.some(message=>/Cannot update a component|changing a controlled input/.test(message)),app.errors.join('\n'));
  if(role==='owner'){
   assert.ok(seen.length>0);
   const expectedValues=new Set(['','Shree Sai Nivas','Kaveri Heights']);
   for(const full of ['Shree Sai Nivas','Kaveri Heights'])for(let length=1;length<=full.length;length++)expectedValues.add(full.slice(0,length));
   assert.ok(seen.every(value=>expectedValues.has(value)),'watch must not observe stale or unrelated values');
  }
 }finally{subscription?.unsubscribe();await app.unmount();}
});
