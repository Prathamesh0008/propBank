const {test}=require('node:test'),assert=require('node:assert/strict');
const {isolated,users,request,route}=require('./fixtures/native-server.cjs');
const {design}=require('../scripts/preview-transactional-emails.cjs').previewModules();
const property={id:'P',title:'Synthetic home',location:'Example Road, Pune',unitNumber:'101',expectedRent:'99000',monthlyRent:'88000',securityDeposit:'77000',agreementStartDate:'2020-01-01',agreementEndDate:'2020-12-31'};
const tenancy={monthlyRent:'12000',securityDeposit:0,leaseStartDate:'2027-01-01',leaseEndDate:'2027-12-31',paymentDueDate:'5'};
for(const registered of [false,true])test((registered?'registered pending':'unregistered')+' invitation has no private property or financial context',()=>{
 const app=isolated();app.env.APP_URL='https://preview.propbank.invalid';const mail=app.load('@/lib/server/services/relationship-invitation-email').invitationEmailTemplate('tenant',false,registered,{recipientName:'Rushikesh Tester'});
 assert.match(mail.text,registered?/Hello Rushikesh,/:/Hello,/);assert.doesNotMatch(mail.html+mail.text,/Contractual monthly rent|Security deposit|Agreement starts|Agreement ends|Example Road|Synthetic home|Unit:/);assert.match(mail.text,/not be linked.*verification and confirmation/);
 assert.equal(app.emails.length,0);assert.equal(app.writes.length,0);
});
test('confirmed summary maps only canonical tenancy financial values, retains zero deposit and displays one address',()=>{
 const context=design.confirmedTenancyEmailContext(property,tenancy,{greeting:'Rushikesh Tester',status:'Tenancy confirmed'}),mail=design.renderTransactionalEmail('Tenancy Confirmed','','Your tenancy has been confirmed.',undefined,context);
 for(const expected of ['Synthetic home','12,000','Agreement starts','01/01/2027','31/12/2027','Rent due day: 5','Security deposit: '+String.fromCharCode(8377)+'0'])assert.ok(mail.text.includes(expected),expected);
 assert.doesNotMatch(mail.text,/99,000|88,000|77,000|2020/);
 const address=design.emailRows(context.rows).find(row=>row.label==='Address').value;assert.equal(mail.text.split(address).length-1,1);assert.equal(mail.html.split(design.emailEscape(address)).length-1,1);
});
test('missing/legacy canonical fields never fall back to property asking rent, stale dates or object placeholders',()=>{
 const context=design.confirmedTenancyEmailContext(property,{}),mail=design.renderTransactionalEmail('Confirmed','','Confirmed.',undefined,context);
 assert.match(mail.text,/Synthetic home/);assert.doesNotMatch(mail.text,/99,000|88,000|77,000|2020|Contractual monthly rent|Agreement starts|Security deposit|undefined|\[object Object\]/);
 const minimal=design.renderTransactionalEmail('Confirmed','','Confirmed.',undefined,design.confirmedTenancyEmailContext({},undefined));assert.doesNotMatch(minimal.text,/Address:|Property:|null|undefined/);
});
const owner={personName:'Reported Owner',email:'owner@test.invalid',phone:'9123456781',companyName:'',alternatePhone:'',workingProfile:''};
const rental={rentalStatus:'rented',tenantFirstName:'Tenant',tenantLastName:'Fixture',tenantEmail:'tenant@test.invalid',mobileNumber:'9123456782',monthlyRent:'25000',securityDeposit:'0',paymentDueDate:'5',agreementPeriod:'12',agreementStartDate:'2026-11-01',agreementEndDate:'2027-10-31',maintenanceToBePaidBy:'shared'};
const body={propertyTitle:'Private synthetic home',propertyType:'residential',propertyCategory:'residential',structure:'Flat',configuration:'2 BHK',location:'Synthetic private street',listingType:'rent',rentalStatus:'available',expectedRent:'99000',images:[],internalImages:[],adminOwner:owner,adminRental:rental};
async function setup(){const app=isolated({users:structuredClone(users)});app.env.APP_URL='https://preview.propbank.invalid';app.env.TEST_STRICT_TRANSACTIONS='1';app.state.users.owner.name='Asha Owner';app.state.users.tenant.name='Ravi Tenant';for(const uid of Object.keys(users))app.claims[uid]={auth_time:Math.floor(Date.now()/1000)};const response=await route(app,'admin/properties').POST(request('/admin/properties','admin','POST',body));assert.equal(response.status,200,await response.clone().text());const id=(await response.json()).property.id;for(const uid of ['owner','tenant'])assert.equal((await route(app,'relationship-links').POST(request('/relationship-links',uid,'POST',{action:'discover'}))).status,200);return {app,id};}
async function accept(app,kind){const claim=Object.values(app.state.relationship_links).find(row=>row.relationship===kind),p=app.state.properties[claim.propertyId],response=await route(app,'relationship-links').POST(request('/relationship-links',kind,'POST',{action:'accept_admin_invitation',claimId:claim.id,expectedVersion:claim.version,expectedTenancyRevision:Number(p.tenancyRevision||0),expectedRentTermsVersion:Number(p.rentTermsVersion||0)}));assert.equal(response.status,200,await response.clone().text());}
for(const order of [['owner','tenant'],['tenant','owner']])test('actual admin acceptance '+order.join(' then ')+' sends canonical terms only on authorized tenancy confirmation',async()=>{
 const {app,id}=await setup();const all=()=>Object.values(app.state.email_deliveries||{}),participants=()=>all().filter(row=>row.eventType==='relationship.admin_linked');
 for(const mail of all().filter(row=>/^relationship\..+_invitation$/.test(row.eventType)))assert.doesNotMatch(mail.html+mail.text,/Private synthetic home|Synthetic private street|25,000|Security deposit/);
 await accept(app,order[0]);for(const mail of participants()){assert.equal(mail.recipientRole,'owner');assert.doesNotMatch(mail.text,/Contractual monthly rent|25,000/);}
 const before=new Set(participants().map(row=>row.id));await accept(app,order[1]);const confirmed=participants().filter(row=>!before.has(row.id));assert.equal(confirmed.length,2);
 for(const mail of confirmed){assert.match(mail.text,/Private synthetic home/);assert.match(mail.text,/Contractual monthly rent:.*25,000/);assert.match(mail.text,/Security deposit:.*0/);assert.match(mail.text,/01\/11\/2026/);assert.match(mail.text,/31\/10\/2027/);assert.match(mail.text,/Rent due day: 5/);assert.match(mail.text,mail.recipientUID==='owner'?/Hello Asha,/:/Hello Ravi,/);assert.doesNotMatch(mail.text,/99,000/);const address=design.emailRows(design.propertyEmailContext(app.state.properties[id]).rows).find(row=>row.label==='Address').value;assert.equal(mail.text.split(address).length-1,1);}
 assert.equal(app.emails.length,0);assert.equal(Object.keys(app.state.properties).length,1);assert.equal(Object.values(app.state.tenants)[0].userUID,'tenant');
});

test('legacy property-level deposit is used only for one matching active tenancy; multiple/mismatched tenancies stay private',()=>{
 for(const [rows,visible]of [[[{id:'T',isActive:true}],true],[[{id:'U',isActive:true}],false],[[{id:'T',isActive:true},{id:'U',isActive:true}],false]]){
  const context=design.confirmedTenancyEmailContext({...property,securityDeposit:'24000',tenants:rows},{id:'T',monthlyRent:'12000',securityDeposit:''}),formatted=design.emailRows(context.rows);assert.equal(formatted.some(row=>row.label==='Security deposit'),visible);if(visible)assert.equal(formatted.find(row=>row.label==='Security deposit').value,String.fromCharCode(8377)+'24,000');
 }
});

test('ordinary confirmed Add Tenant email uses canonical tenant terms rather than listing rent and preserves owner/tenant identity',async()=>{
 const {properties}=require('./fixtures/native-server.cjs'),app=isolated({users:structuredClone(users),properties:{P:{...structuredClone(properties.P),tenants:[],rentalStatus:'available',expectedRent:'99000',monthlyRent:'88000'}}});app.env.APP_URL='https://preview.propbank.invalid';app.env.TEST_STRICT_TRANSACTIONS='1';app.claims.tenant={emailVerified:true,phoneNumber:'+919123456789',phone_number:'+919123456789',auth_time:Math.floor(Date.now()/1000)};
 const result=await route(app,'tenants').POST(request('/tenants','owner','POST',{propertyId:'P',ownerUID:'owner',tenants:[{firstName:'Tenant',lastName:'Fixture',email:'tenant@test.invalid',phone:'9123456789',monthlyRent:'12000',securityDeposit:'24000',leaseStartDate:'2026-01-01',leaseEndDate:'2026-12-31',paymentDueDate:'5'}]}));assert.equal(result.status,200,await result.clone().text());
 const claim=Object.values(app.state.relationship_links).find(row=>row.relationship==='tenant'),response=await route(app,'relationship-links').POST(request('/relationship-links','tenant','POST',{action:'confirm_tenancy',claimId:claim.id}));assert.equal(response.status,200,await response.clone().text());
 const mails=Object.values(app.state.email_deliveries).filter(row=>row.eventType==='relationship.tenant_linked');assert.equal(mails.length,2);for(const mail of mails){assert.match(mail.text,/Contractual monthly rent:.*12,000/);assert.match(mail.text,/Security deposit:.*24,000/);assert.match(mail.text,/01\/01\/2026/);assert.match(mail.text,/31\/12\/2026/);assert.match(mail.text,/Rent due day: 5/);assert.ok(mail.text.includes('Hello '+app.state.users[mail.recipientUID].name.split(' ')[0]+','));assert.doesNotMatch(mail.text,/99,000|88,000/);}
 assert.equal(app.emails.length,0);
});
