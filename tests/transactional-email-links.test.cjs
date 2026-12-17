const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {isolated}=require('./fixtures/native-server.cjs');
const app=isolated(),links=require('../scripts/preview-transactional-emails.cjs').previewModules().links,design=app.load('@/lib/email-design');
for(const [event,role,expected] of [
 ['relationship.tenant_linked','tenant','/manage-property/P#relationships'],
 ['agreement.renewed','owner','/manage-property/P#agreement'],
 ['rent.payment_recorded','tenant','/manage-property/P#overview'],
 ['tenancy.rental_terms_updated','owner','/manage-property/P#overview'],
 ['maintenance.updated','requester','/manage-property/P?request=R#maintenance'],
 ['document.uploaded','tenant','/attach-documents/P?document=R'],
 ['inspection.updated','owner','/manage-property/P#inspection'],
 ['review.created','owner','/manage-property/P#reports'],
 ['visit.updated','requester','/visit-planner?visit=R'],
 ['visit.updated','owner','/manage-property/P#visits'],
 ['visit.updated','admin','/admin?tab=visits&visit=R'],
 ['enquiry.assigned','agent','/manage-property?enquiry=R#assigned-enquiries'],
 ['enquiry.created','admin','/admin?tab=enquiries&enquiry=R'],
 ['negotiation.updated','owner','/manage-property/P?offer=R#negotiation'],
 ['negotiation.updated','customer','/manage-property?offer=R#assigned-offers'],
 ['negotiation.updated','admin','/admin?tab=offers&offer=R'],
 ['maintenance.updated','admin','/admin?tab=service-requests&request=R'],
 ['user.profile_changed','user','/my-account'],
 ['owner_verification.approved','owner','/manage-property/P#relationships'],
])test(event+' / '+role+' targets existing authorized destination',()=>assert.equal(links.transactionalAction(event,role,'P','R').path,expected));
test('invitation registration return retains only opaque review target; opening grants no relationship',()=>{
 const id='a'.repeat(64),registered=links.invitationReviewPath(id,true),unregistered=links.invitationReviewPath(id,false);
 assert.equal(registered,'/manage-property?connection='+id.slice(0,16)+'#pending-connections');
 const next=new URL(unregistered,'https://example.invalid').searchParams.get('next');assert.equal(next,registered);
 assert.equal(links.validatedEmailPath(unregistered),unregistered);assert.ok(!unregistered.includes(id));
 assert.equal(app.load('@/lib/auth-navigation').safeAuthNext(next),registered);
 assert.equal(links.emailConnectionTarget('?connection='+id.slice(0,16)),id.slice(0,16));
 assert.equal(links.emailConnectionTarget('?connection=other@example.invalid'),'');
 const source=fs.readFileSync('src/features/properties/PendingConnections.tsx','utf8');assert.match(source,/setExpanded/);
});
test('CTA validation rejects external origins, sensitive query keys, malformed paths and nested auth redirects',()=>{
 for(const value of ['//evil.invalid','https://evil.invalid','javascript:alert(1)','/property/%2fescape','/my-account?%74oken=secret','/my-account?email=private','/auth?mode=register&next=https%3A%2F%2Fevil.invalid','/auth?mode=register&next=%2Fauth'])assert.equal(links.validatedEmailPath(value),'',value);
});
test('recipient first names and safe fallback do not infer identity from email or objects',()=>{
 for(const value of [null,undefined,{},'[object Object]','null','undefined','recipient@example.invalid','<b>Jane</b>'])assert.equal(design.emailFirstName(value),'');
 assert.equal(design.emailFirstName('  Asha Desai '),'Asha');
 const mail=design.renderTransactionalEmail('Update','','Update',undefined,{greeting:'Asha Desai'});assert.match(mail.text,/Hello Asha,/);assert.ok(mail.html.indexOf('Hello Asha,')<mail.html.indexOf('<h1'));
});
test('canonical summary retains zero and distinct rent meanings; duplicate address appears once in each body',()=>{
 const address='Example Lane, Pune',context=design.propertyEmailContext({id:'P',title:'Sample Home',address},[{label:'Expected rent',value:40000,format:'money'},{label:'Contractual rent',value:32000,format:'money'},{label:'Deposit',value:0,format:'money'},{label:'Address',value:address}]);
 const mail=design.renderTransactionalEmail('Tenancy Confirmed','','Your tenancy is confirmed.',undefined,context);
 assert.equal(mail.html.split(address).length-1,1);assert.equal(mail.text.split(address).length-1,1);
 for(const label of ['Expected rent','Contractual rent','Deposit','Property reference'])assert.ok(mail.html.includes(label)&&mail.text.includes(label));
 assert.doesNotMatch(mail.html,/undefined|\[object Object\]/);
});
test('record targeting never fetches, changes relationships or widens loaded scope',()=>{
 const source=fs.readFileSync('src/hooks/useEmailTarget.ts','utf8');assert.match(source,/ids\.includes\(target\)/);assert.match(source,/prefers-reduced-motion/);assert.match(source,/observer\?\.disconnect\(\)/);assert.match(source,/cancelAnimationFrame/);assert.doesNotMatch(source,/fetch\(|workflowRequest|\.mutate\(/);
 for(const file of ['src/features/services/ServiceRequestWorkflow.tsx','src/features/negotiations/NegotiationPanel.tsx','src/features/enquiries/EnquiryInbox.tsx','src/features/visit-planner/VisitPlanner.tsx'])assert.match(fs.readFileSync(file,'utf8'),/useEmailTarget/);
});

for(const kind of ['owner','tenant'])for(const registered of [false,true])test(kind+' invitation / '+(registered?'registered':'unregistered')+' privacy, greeting and return path',()=>{
 const fixture=isolated(),template=fixture.load('@/lib/server/services/relationship-invitation-email').invitationEmailTemplate(kind,true,registered,{claimId:'b'.repeat(64),recipientName:'Asha Desai'});
 assert.ok(template);assert.match(template.text,registered?/Hello Asha,/:/Hello,/);assert.match(template.text,/No ownership or tenancy access is granted/);
 assert.match(template.subject,registered?/Action Required: Review/:/Invited to Join/);
 assert.ok(template.html.includes(registered?'connection=bbbbbbbbbbbbbbbb':'mode=register'));
 assert.doesNotMatch(template.text,/Security deposit|Contractual monthly rent|Property reference|Unit:/);
 assert.ok(!template.html.includes('b'.repeat(64)));assert.match(template.html,/max-width:620px/);
});
test('actual staged participant mail greets verified profile, not the other participant or typed recipient context',async()=>{
 const fixture=isolated({users:{owner:{uid:'owner',name:'Asha Desai',email:'asha@test.invalid',isActive:true,role:'individual'}}});
 const service=fixture.load('@/lib/server/services/transactional-email'),db=fixture.load('@/lib/server/firestore').getDatabase();
 await db.runTransaction(async tx=>{const staged=await service.stageUserEvent(tx,{eventType:'user.profile_changed',eventId:'greeting-fixture',templateId:'account-security',subject:'Account updated',bodyHtml:'<p>Updated.</p>',bodyText:'Updated.',recipients:[{uid:'owner',role:'user',name:'Wrong Tenant Name'}]});staged.write();});
 const mail=Object.values(fixture.state.email_deliveries).find(row=>row.html);assert.match(mail.html,/Hello Asha,/);assert.doesNotMatch(mail.html,/Wrong Tenant Name/);assert.equal(fixture.emails.length,0);
});

test('executed DOM targeting opens containing disclosure, scrolls/focuses authorized record and cleans up',()=>{
 const ts=require('typescript'),code=ts.transpileModule(fs.readFileSync('src/hooks/useEmailTarget.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 for(const permitted of [true,false]){
  let effect,missing=false,focused=0,scrolled,cleared=0;const parent={tagName:'DETAILS',open:false,parentElement:null},node={parentElement:parent,style:{},setAttribute(){},scrollIntoView(value){scrolled=value;},focus(){focused++;}},output={};
  new Function('exports','require','window','document','requestAnimationFrame','cancelAnimationFrame',code)(output,name=>name==='react'?{useEffect:fn=>{effect=fn;},useRef:()=>({current:''}),useState:()=>[false,value=>{missing=value;}]}:links,{location:{search:'?visit=R'},matchMedia:()=>({matches:true})},{getElementById:()=>node},fn=>{fn();return 1;},()=>{cleared++;});
  output.useEmailTarget('visit','visit-',permitted?['R']:[],true);const cleanup=effect();
  assert.equal(focused,permitted?1:0);assert.equal(parent.open,permitted);assert.equal(missing,!permitted);if(permitted){assert.equal(scrolled.behavior,'auto');assert.equal(node.style.scrollMarginTop,'112px');cleanup();assert.equal(cleared,1);}
 }
});
test('executed invitation targeting opens only verified matching pending requests; terminal links never approve',()=>{
 const ts=require('typescript'),source=fs.readFileSync('src/features/properties/PendingConnections.tsx','utf8'),sf=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let callback;
 function visit(n){if(ts.isCallExpression(n)&&n.expression.getText(sf)==='useEffect'&&n.arguments[0]?.getText(sf).includes('emailConnectionTarget'))callback=n.arguments[0].getText(sf);ts.forEachChild(n,visit);}visit(sf);assert.ok(callback);
 const code=ts.transpileModule('const effect='+callback+';', {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 for(const status of ['pending','rejected','expired','wrong-account','unverified']){
  let expanded=false,notice='',history=false;const data={emailVerified:status!=='unverified',connections:status==='wrong-account'?[]:[{id:'a'.repeat(64),status}]};
  const effect=new Function('data','query','emailConnectionTarget','window','setTargetNotice','connectionPending','setTargetHistory','CONNECTION_LABELS','requestAnimationFrame','cancelAnimationFrame','document','setExpanded',code+';return effect;')(data,{isError:false},()=> 'a'.repeat(16),{location:{search:'?connection='+ 'a'.repeat(16)}},value=>notice=value,value=>value==='pending',value=>history=value,{rejected:'Rejected',expired:'Expired'},()=>1,()=>{},{querySelector:()=>null},update=>{expanded=!!update({})['a'.repeat(64)];});
  effect();assert.equal(expanded,status==='pending');if(['rejected','expired'].includes(status)){assert.equal(history,true);assert.match(notice,/Opening this link does not change its status/);}if(status==='wrong-account')assert.match(notice,/unavailable/);
 }
});

test('role-private property names cannot leak through generated subjects',async()=>{
 const fixture=isolated({users:{member:{uid:'member',name:'Asha Desai',email:'asha@test.invalid',isActive:true,role:'individual'}}}),db=fixture.load('@/lib/server/firestore').getDatabase(),service=fixture.load('@/lib/server/services/transactional-email');
 await db.runTransaction(async tx=>{const staged=await service.stageUserEvent(tx,{eventType:'user.profile_changed',eventId:'scoped-subject',templateId:'account-security',subject:'Account update',bodyHtml:'<p>Updated.</p>',bodyText:'Updated.',recipients:[{uid:'member',role:'user'}],emailContext:{rows:[{label:'Property',value:'PRIVATE OWNER PROPERTY',roles:['owner']}]}});staged.write();});
 const mail=Object.values(fixture.state.email_deliveries).find(row=>row.html);assert.doesNotMatch(mail.subject+mail.html+mail.text,/PRIVATE OWNER PROPERTY/);
});
