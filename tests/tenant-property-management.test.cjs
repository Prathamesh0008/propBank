const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {isolated,users,request,route,context}=require('./fixtures/native-server.cjs');

function fixture(){
  const tenancy={id:'T',propertyId:'P',userUID:'tenant',isActive:true,linkConfirmationRequired:false,monthlyRent:'25000'};
  const property={id:'P',title:'Tenant home',buildingName:'Tenant home',createdAs:'tenant',submittedByUID:'tenant',ownerUID:'',connectedOwnerUID:'owner',connectedOwnerAt:new Date('2026-12-20'),relationshipHistory:[{action:'owner_connection_accepted',actorUID:'owner'}],ownershipVerification:'pending',moderationStatus:'private_management',moderationRevision:0,listingType:'rent',rentalStatus:'rented',status:'active',isActive:true,images:[],internalImages:[],tenants:[{...tenancy,firstName:'Tenant',email:'tenant@test.invalid'}]};
  return isolated({users,properties:{P:property,O:{...property,id:'O',createdAs:'owner',submittedByUID:'owner',ownerUID:'owner',tenants:[{...tenancy,propertyId:'O'}]}},tenants:{T:tenancy}});
}
const put=(app,id,uid,body)=>route(app,'properties/[id]').PUT(request(`/properties/${id}`,uid,'PUT',body),context(id));

test('Tenant submitter edits their property details, with images and ownership state preserved',async()=>{
  const app=fixture();
  const read=await route(app,'properties/[id]').GET(request('/properties/P','tenant'),context('P'));
  assert.equal(read.status,200);assert.equal((await read.json()).property.title,'Tenant home');
  const response=await put(app,'P','tenant',{title:'Tenant home updated',specificComments:'Fresh paint'});
  assert.equal(response.status,200,await response.clone().text());
  const saved=app.state.properties.P;
  assert.equal(saved.title,'Tenant home updated');assert.equal(saved.specificComments,'Fresh paint');
  assert.equal(saved.ownerUID,'');assert.equal(saved.connectedOwnerUID,'owner');assert.equal(saved.ownershipVerification,'pending');assert.equal(saved.moderationStatus,'private_management');assert.equal(saved.tenants[0].userUID,'tenant');
});

test('Tenant archive and restore affect one property, not its Owner or tenancy records',async()=>{
  const app=fixture(),before=structuredClone(app.state.tenants.T),owner=structuredClone(app.state.properties.O);
  const archived=await put(app,'P','tenant',{status:'inactive',isActive:false});
  assert.equal(archived.status,200,await archived.clone().text());assert.equal(app.state.properties.P.status,'inactive');assert.equal(app.state.properties.P.isActive,false);
  assert.deepEqual(app.state.tenants.T,before);assert.deepEqual(app.state.properties.O,owner);
  const restored=await put(app,'P','tenant',{status:'active'});
  assert.equal(restored.status,200,await restored.clone().text());assert.equal(app.state.properties.P.isActive,true);
});

test('Other tenants and Tenant on Owner-created property cannot edit or archive',async()=>{
  const app=fixture(),snapshot=structuredClone(app.state.properties);
  for(const [id,uid] of [['P','other'],['O','tenant']])for(const body of [{title:'Unauthorized'},{status:'inactive',isActive:false}]){
    const result=await put(app,id,uid,body);assert.equal(result.status,403);
  }
  assert.deepEqual(app.state.properties,snapshot);
});

test('Tenant cannot alter Owner identity, moderation, tenancy or contractual terms',async()=>{
  const app=fixture();for(const body of [{ownerUID:'tenant'},{ownershipVerification:'verified'},{moderationStatus:'approved'},{tenants:[]},{monthlyRent:'1'},{listingType:'sell'},{status:'inactive',title:'Mixed action'}]){
    const result=await put(app,'P','tenant',body);assert.ok([400,403].includes(result.status),await result.clone().text());
  }
  assert.equal(app.state.properties.P.ownerUID,'');assert.equal(app.state.properties.P.moderationStatus,'private_management');assert.equal(app.state.tenants.T.monthlyRent,'25000');
});

test('Existing Owner edit remains available and Tenant menu is scoped to own submissions',async()=>{
  const app=fixture(),owner=await put(app,'O','owner',{title:'Owner updated'});
  assert.equal(owner.status,200,await owner.clone().text());assert.equal(app.state.properties.O.title,'Owner updated');
  const menu=fs.readFileSync('src/features/properties/ManageProperty.tsx','utf8');
  assert.match(menu,/property\.createdAs==='tenant'&&property\.submittedByUID===user\?\.uid/);
  assert.match(menu,/handleArchive\(property\.id\)/);
  const edit=fs.readFileSync('src/features/properties/EditProperty.tsx','utf8');
  assert.match(edit,/isTenantSubmissionEditor/);assert.match(edit,/uploadedImages/);assert.match(edit,/uploadedInternalImages/);
});
