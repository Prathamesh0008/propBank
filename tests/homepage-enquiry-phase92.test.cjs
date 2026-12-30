const validationModules=require('./fixtures/native-server.cjs').isolated();
﻿const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript'),React=require('react');
function harness(user=null,reply={success:true},status=200){let values=[],refs=[],refCursor=0,cursor=0,effects=[],calls=[],toasts=[];const out={};const ui=new Proxy({},{get:(_,k)=>k==='__esModule'?true:k});const source=fs.readFileSync('src/features/landing-page/GeneralInquiryForm.tsx','utf8');const hooks={...React,useRef:initial=>{const i=refCursor++;return refs[i]||(refs[i]={current:initial})},useState:initial=>{const i=cursor++;if(!(i in values))values[i]=initial;return[values[i],v=>values[i]=typeof v==='function'?v(values[i]):v]},useEffect:fn=>{if(!effects.length)effects.push(fn)}};
const multiSelectComponent=(()=>{const mod={};const code=ts.transpileModule(fs.readFileSync('src/components/MultiSelectDropdown.tsx','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;new Function('exports','require',code)(mod,name=>name.endsWith('.css')?{__esModule:true,default:new Proxy({},{get:(_,k)=>String(k)})}:require(name));return mod;})();
new Function('exports','Date','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText)(out,class extends Date{static now(){return new Date('2026-11-21T06:30:00Z').getTime()}},n=>n==='@/components/MultiSelectDropdown'?multiSelectComponent:(n==='@/lib/form-feedback'||n==='@/lib/form-response'||n==='@/lib/property-bhk'||n==='@/lib/property-category')?validationModules.load(n):n==='react'?hooks:n.startsWith('@/ui/')?ui:n==='@/hooks/use-toast'?{useToast:()=>({toast:v=>toasts.push(v)})}:n==='@/firebase'?{auth:{currentUser:user}}:n==='@/lib/api-client'?{apiFetch:async(url,options)=>{calls.push({url,...options,payload:JSON.parse(options.body)});return Response.json(reply,{status})}}:n==='@/utils/config'?{API_BASE_URL:'/api'}:n==='@/lib/form-validation'?{EMAIL_PATTERN:/^[^@\s]+@[^@\s]+\.[^@\s]+$/,indiaCalendarDate:()=> '2026-11-21',validateIndianContact:v=>/^[6-9]\d{9}$/.test(v)?'':'Invalid mobile'}:n==='@/lib/date-format'?{formatDisplayDate:v=>v.split('-').reverse().join('/')}:require(n));
const render=(props={compact:true,disableDemoAutofill:true,alwaysShowCallback:true})=>{cursor=refCursor=0;const tree=out.default(props),nodes=[];function walk(n){if(!n||typeof n!=='object')return;nodes.push(n);const expanded=typeof n.type==='function'?n.type(n.props):n;if(expanded!==n){walk(expanded);return;}React.Children.toArray(n.props?.children).forEach(walk)}walk(tree);return nodes};const field=(id,value)=>render().find(n=>n.props.id===id).props.onChange({target:{value}});const select=(label)=>render().find(n=>n.type==='Button'&&n.props.children===label).props.onClick();const valid=()=>{select('Rent');select('Residential');field('inquiry-location','Pune, Baner');field('name','Synthetic Preview');field('email','preview@example.invalid');field('mobile','9123456789')};const submit=()=>render().find(n=>n.type==='form').props.onSubmit({preventDefault(){},currentTarget:{querySelectorAll:()=>[],querySelector:()=>null}});return{render,field,select,valid,submit,calls,toasts,effects};}
test('homepage uses scoped compact layout while shared contact default stays unchanged',()=>{const h=harness();assert.equal(h.render().find(n=>n.type==='form').props['data-compact-inquiry'],true);assert.equal(h.render({}).find(n=>n.type==='form').props['data-compact-inquiry'],undefined);assert.equal(h.render().find(n=>n.type==='form').props['data-demo-autofill'],'off')});
test('intent and property segments expose accessible selected state for all options',()=>{const h=harness();for(const label of ['Buy','Rent','Sell','Residential','Commercial','Industrial']){h.select(label);assert.equal(h.render().find(n=>n.type==='Button'&&n.props.children===label).props['aria-pressed'],true)}assert.equal(h.calls.length,0)});
test('empty submission preserves required validation and does not request API',async()=>{const h=harness();await h.submit();assert.equal(h.calls.length,0);assert.equal(h.render().filter(n=>n.props.role==='alert').length,6)});
test('invalid email and mobile still rejected',async()=>{const h=harness();h.valid();h.field('email','invalid');h.field('mobile','123');await h.submit();assert.equal(h.calls.length,0);assert.equal(h.render().filter(n=>n.props.role==='alert').length,2)});
test('successful mocked submission preserves exact endpoint, identity and payload then resets',async()=>{const h=harness();h.valid();await h.submit();assert.equal(h.calls.length,1);const c=h.calls[0];assert.equal(c.url,'/api/admin/notifications');assert.equal(c.method,'POST');assert.equal(c.payload.type,'general_inquiry');assert.equal(c.payload.inquiryType,'rent');assert.equal(c.payload.propertyType,'residential');assert.equal(c.payload.location,'Pune, Baner');assert.equal(c.payload.userId,'');assert.equal(c.payload.requestVisit,false);assert.equal(h.toasts[0].title,'Inquiry Submitted!');assert.equal(h.render().find(n=>n.props.id==='name').props.value,'');assert.equal(h.render().find(n=>n.props.id==='inquiry-location').props.value,'')});
test('Homepage and Contact enquiry both require Location below property selection',async()=>{for(const props of [{compact:true,alwaysShowCallback:true},{compact:true}]){const h=harness();const nodes=h.render(props),ids=nodes.map(n=>n.props?.id);assert.ok(ids.indexOf('inquiry-location')<ids.indexOf('name'));assert.ok(ids.indexOf('inquiry-location')>ids.indexOf('inquiry-bhk')||ids.indexOf('inquiry-bhk')<0);assert.equal(nodes.find(n=>n.props.id==='inquiry-location').props.required,true);h.valid();h.field('inquiry-location',' ');await h.submit();assert.equal(h.calls.length,0);assert.ok(h.render(props).some(n=>n.props.id==='inquiry-location-error'));}});
test('authenticated prefill and authoritative user references preserved',async()=>{const h=harness({uid:'synthetic-uid',email:'profile@example.invalid',displayName:'Synthetic Profile'});h.render();h.effects[0]();assert.equal(h.render().find(n=>n.props.id==='email').props.value,'profile@example.invalid');h.valid();await h.submit();assert.equal(h.calls[0].payload.userId,'synthetic-uid');assert.equal(h.calls[0].payload.loggedInUserEmail,'profile@example.invalid')});
test('homepage callback fields are always visible without a checkbox or visit explanation',()=>{const h=harness();assert.ok(h.render().find(n=>n.props.id==='visitDate'));assert.ok(h.render().find(n=>n.props.id==='visitTime'));assert.ok(!h.render().some(n=>n.props.id==='requestVisit'));assert.ok(h.render({}).find(n=>n.props.id==='requestVisit'));});
test('complete callback preference preserves canonical payload and only requests a callback',async()=>{const h=harness();h.valid();h.render().find(n=>n.props.id==='visitDate').props.onChange('2026-11-22');h.render().find(n=>n.type==='Select').props.onValueChange('10:00 AM');await h.submit();assert.equal(h.calls.length,1);assert.equal(h.calls[0].payload.visitDate,'2026-11-22');assert.equal(h.calls[0].payload.visitTime,'10:00 AM');assert.match(h.calls[0].payload.message,/22\/11\/2026/);assert.match(h.calls[0].payload.message,/Preferred callback time/);assert.equal(h.calls[0].payload.requestVisit,true);assert.equal(h.calls[0].url,'/api/admin/notifications');});
for(const [date,time] of [['2026-11-22',''],['','10:00 AM'],['2026-11-20','10:00 AM'],['2026-11-21','11:00 AM'],['2026-11-21','12:00 PM'],['2026-11-22','bad']])test('invalid or incomplete callback retains data: '+date+' '+time,async()=>{const h=harness();h.valid();h.render().find(n=>n.props.id==='visitDate').props.onChange(date);h.render().find(n=>n.type==='Select').props.onValueChange(time);await h.submit();assert.equal(h.calls.length,0);assert.ok(h.render().some(n=>n.props.role==='alert'));assert.equal(h.render().find(n=>n.props.id==='visitDate').props.value,date);assert.equal(h.render().find(n=>n.props.id==='name').props.value,'Synthetic Preview');});
test('today future callback time is allowed using India time',async()=>{const h=harness();h.valid();h.render().find(n=>n.props.id==='visitDate').props.onChange('2026-11-21');h.render().find(n=>n.type==='Select').props.onValueChange('01:00 PM');await h.submit();assert.equal(h.calls.length,1);});
test('submitting disables action and restores after mocked response',async()=>{const h=harness();h.valid();const pending=h.submit();assert.equal(h.render().find(n=>n.props.type==='submit').props.disabled,true);await pending;assert.equal(h.render().find(n=>n.props.type==='submit').props.disabled,false)});
test('provider failure and throttling retain editable data and existing feedback',async()=>{for(const [reply,status,title]of[[{success:false},500,'Error'],[{success:false},429,'Please wait']]){const h=harness(null,reply,status);h.valid();await h.submit();assert.equal(h.toasts[0].title,title);assert.equal(h.render().find(n=>n.props.id==='name').props.value,'Synthetic Preview');assert.equal(h.render().find(n=>n.props.type==='submit').props.disabled,false)}});
test('section uses approved local architecture, heading and responsive scoped layout',()=>{const s=fs.readFileSync('src/features/landing-page/QuickInquirySection.tsx','utf8'),css=fs.readFileSync('src/features/landing-page/QuickInquirySection.module.css','utf8');assert.match(s,/about-residences.webp/);assert.doesNotMatch(s,/planning.jpg/);assert.match(s,/Let's Find Your/);assert.match(css,/\.45fr/);assert.match(css,/\.55fr/);assert.match(css,/max-width:700px/);assert.match(css,/grid-template-columns:1fr/);assert.match(css,/aria-pressed="true"/)});

test('homepage marks all required labels while optional callback labels remain unstarred',()=>{const h=harness();const labels=h.render().filter(n=>n.type==='Label');const stars=labels.filter(n=>React.Children.toArray(n.props.children).some(c=>c&&c.props?.['aria-hidden']==='true'));assert.equal(stars.length,6);for(const label of ['I want to','Property Type','Location','Name','Email ID','Mobile No.'])assert.ok(stars.some(n=>React.Children.toArray(n.props.children).includes(label)));});

test('rapid repeated submit events issue only one enquiry request',async()=>{const h=harness();h.valid();const first=h.submit(),second=h.submit();await Promise.all([first,second]);assert.equal(h.calls.length,1);});

test('both Homepage and Contact forms support multi-select BHK and Structure and clear on category switch',async()=>{
 for(const props of [{compact:true,disableDemoAutofill:true,alwaysShowCallback:true},{}]){
  const h=harness();
  const find=(pred,p=props)=>h.render(p).find(pred);
  const findAll=(pred,p=props)=>h.render(p).filter(pred);
  const submitForm=()=>find(n=>n.type==='form').props.onSubmit({preventDefault(){},currentTarget:{querySelectorAll:()=>[],querySelector:()=>null}});
  const pick=label=>find(n=>n.type==='Button'&&n.props.children===label).props.onClick();
  const fill=(id,value)=>find(n=>n.props.id===id).props.onChange({target:{value}});

  pick('Buy');pick('Residential');fill('inquiry-location','Pune');fill('name','Test Buyer');fill('email','buyer@example.invalid');fill('mobile','9123456789');
  find(n=>n.type==='button'&&n.props.id==='inquiry-bhk').props.onClick();
  let boxes=findAll(n=>n.type==='input'&&n.props.type==='checkbox');
  assert.equal(boxes.length,5);
  boxes[0].props.onChange({target:{checked:true}});
  boxes=findAll(n=>n.type==='input'&&n.props.type==='checkbox');
  boxes[1].props.onChange({target:{checked:true}});
  await submitForm();
  assert.equal(h.calls.at(-1).payload.bhk,'1,2');
  assert.equal(h.calls.at(-1).payload.structure,undefined);
  assert.match(h.calls.at(-1).payload.message,/1 BHK, 2 BHK/);

  // Industrial Structure multi-select & clearing BHK on switch
  pick('Buy');pick('Residential');
  find(n=>n.type==='button'&&n.props.id==='inquiry-bhk').props.onClick();
  findAll(n=>n.type==='input'&&n.props.type==='checkbox')[2].props.onChange({target:{checked:true}});
  pick('Industrial');
  assert.ok(!find(n=>n.type==='button'&&n.props.id==='inquiry-bhk'));
  find(n=>n.type==='button'&&n.props.id==='inquiry-structure').props.onClick();
  boxes=findAll(n=>n.type==='input'&&n.props.type==='checkbox');
  assert.equal(boxes.length,4);
  boxes[1].props.onChange({target:{checked:true}});
  boxes=findAll(n=>n.type==='input'&&n.props.type==='checkbox');
  boxes[2].props.onChange({target:{checked:true}});
  fill('inquiry-location','Mumbai');fill('name','Industrial Buyer');fill('email','ind@example.invalid');fill('mobile','9123456789');
  await submitForm();
  assert.equal(h.calls.at(-1).payload.structure,'RCC,Shed');
  assert.equal(h.calls.at(-1).payload.bhk,undefined);
  assert.match(h.calls.at(-1).payload.message,/RCC, Shed/);
 }
});

test('server validates enquiry BHK/Structure, stores normalized fields, deduplicates retries, and includes them in email',async()=>{
 const {isolated,route}=require('./fixtures/native-server.cjs');
 const app=isolated();
 const {inquiryMailEvent}=app.load('@/lib/server/services/group2-mail');
 const send=body=>route(app,'admin/notifications').POST(new Request('http://local/api/admin/notifications',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));
 const base={type:'general_inquiry',inquiryType:'buy',userName:'Ada Test',userEmail:'ada@example.invalid',userPhone:'9123456789',location:' Pune, Baner ',requestVisit:false};

 // Valid Residential multi-select BHK + duplicate retry
 const res1=await send({...base,propertyType:'residential',bhk:'2,1,2'});
 assert.equal(res1.status,201);
 const body1=await res1.json();
 assert.equal(body1.notification.bhk,'1,2');
 assert.equal(body1.notification.location,'Pune, Baner');
 assert.equal(Object.values(app.state.admin_notifications).find(row=>row.type==='general_inquiry').location,'Pune, Baner');
 assert.equal(body1.duplicate,false);
 const res2=await send({...base,propertyType:'residential',bhk:'1,2'});
 assert.equal(res2.status,200);
 assert.equal((await res2.json()).duplicate,true);

 // Valid Industrial multi-select Structure
 const res3=await send({...base,userEmail:'ind@example.invalid',propertyType:'industrial',structure:'Shed,RCC'});
 assert.equal(res3.status,201);
 assert.equal((await res3.json()).notification.structure,'RCC,Shed');

 // Legacy compatibility: optional fields omitted
 const res4=await send({...base,userEmail:'legacy@example.invalid',propertyType:'commercial'});
 assert.equal(res4.status,201);
 const legacyData=(await res4.json()).notification;
 assert.equal(legacyData.bhk,undefined);
 assert.equal(legacyData.structure,undefined);

 // Server rejects invalid and cross-category combinations
 assert.equal((await send({...base,userEmail:'bad1@example.invalid',propertyType:'residential',bhk:'9'})).status,400);
 assert.equal((await send({...base,userEmail:'bad2@example.invalid',propertyType:'residential',structure:'Office'})).status,400);
 assert.equal((await send({...base,userEmail:'bad3@example.invalid',propertyType:'commercial',bhk:'2'})).status,400);
 assert.equal((await send({...base,userEmail:'bad4@example.invalid',propertyType:'commercial',structure:'Shed'})).status,400);
 assert.equal((await send({...base,userEmail:'bad5@example.invalid',propertyType:'industrial',structure:'Office'})).status,400);

 // Admin email includes BHK / Structure when present and omits when absent
 const bhkMail=inquiryMailEvent({id:'E1',...base,propertyType:'residential',bhk:'1,2'});
 assert.match(bhkMail.html,/BHK/);assert.match(bhkMail.html,/1 BHK, 2 BHK/);
 const structMail=inquiryMailEvent({id:'E2',...base,propertyType:'industrial',structure:'RCC,Shed'});
 assert.match(structMail.html,/Structure/);assert.match(structMail.html,/RCC, Shed/);
 const legacyMail=inquiryMailEvent({id:'E3',...base,propertyType:'commercial'});
 assert.doesNotMatch(legacyMail.html,/>BHK<|>Structure</);
 assert.match(bhkMail.html,/Location/);assert.match(bhkMail.html,/Pune, Baner/);
 assert.equal((await send({...base,userEmail:'missing@example.invalid',propertyType:'residential',location:'   '})).status,400);
 assert.equal((await send({...base,userEmail:'long@example.invalid',propertyType:'residential',location:'x'.repeat(161)})).status,400);

 // Admin UI source conditionally displays BHK and Structure without placeholder rows
 const adminSrc=fs.readFileSync('src/features/admin/AdminServiceRequestsTab.tsx','utf8');
 assert.match(adminSrc,/notification\.propertyType === 'residential' && parseBhkSelections\(notification\.bhk\)\.length > 0/);
 assert.match(adminSrc,/notification\.location\?\.trim\(\)/);
 assert.match(adminSrc,/notification\.propertyType === 'commercial' \|\| notification\.propertyType === 'industrial'/);
 assert.match(adminSrc,/Structure:/);
});
