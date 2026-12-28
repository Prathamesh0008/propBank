const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');

// Render the real component with isolated query results; no browser, database,
// auth service or network is used. Event mutations are covered by API fixtures.
function render(result={},reviewId='',expandedIds=reviewId?[reviewId]:[],propertyId) {
  let stateIndex=0;
  const cache=new Map();
  const query={isLoading:false,isFetching:false,isError:false,error:null,refetch:async()=>{},...result};
  const load=file=>{
    file=path.resolve(file);
    if(!path.extname(file))file+=fs.existsSync(file+'.tsx')?'.tsx':'.ts';
    if(cache.has(file))return cache.get(file);
    const output={};cache.set(file,output);
    const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
    const scopedRequire=name=>{
      if(name==='react')return {...React,useState:initial=>React.useState(++stateIndex===4?Object.fromEntries(expandedIds.map(id=>[id,true])):initial)};
      if(name==='@tanstack/react-query')return {useQuery:()=>query,useQueryClient:()=>({invalidateQueries:async()=>{}})};
      if(name==='@/contexts/AuthContext')return {useAuth:()=>({user:{uid:'tenant',phoneNumber:'+919123456789'}})};
      if(name==='@/lib/api-client')return {apiFetch:()=>{throw new Error('Rendering must not access the network');}};
      if(name==='@/lib/navigation')return {Link:({to,children,...rest})=>React.createElement('a',{href:to,...rest},children)};
      if(name.endsWith('.module.css'))return new Proxy({},{get:(_,key)=>key==='__esModule'?false:String(key)});
      if(name.startsWith('@/'))return load(path.resolve('src',name.slice(2)));
      if(name.startsWith('.'))return load(path.resolve(path.dirname(file),name));
      return require(name);
    };
    new Function('require','exports',code)(scopedRequire,output);return output;
  };
  const component=load(path.resolve('src/features/properties/PendingConnections.tsx')).default;
  return renderToStaticMarkup(React.createElement(component,{propertyId}));
}
const connection=overrides=>({id:'a'.repeat(64),reference:'aaaaaaaa',relationship:'tenant',status:'pending_tenant_acceptance',viewer:'candidate',version:1,expiresAt:'2099-01-01T00:00:00Z',acceptanceReady:true,...overrides});
const data=connections=>({emailVerified:true,connections,truncated:false});

test('pending section renders loading without claiming there are no connections',()=>{const html=render({isLoading:true});assert.match(html,/Pending Connections/);assert.match(html,/role="status"/);assert.match(html,/Loading pending connections/);assert.doesNotMatch(html,/No pending connections/);});

test('verified empty state reserves no dashboard space and contains no illustrative connections',()=>{const html=render({data:data([])});assert.equal(html,'');assert.doesNotMatch(html,/Accept Tenancy|Property example|Rental invitation/);});

test('email verification requirement links to existing authentication without phone OTP controls',()=>{const html=render({data:{...data([]),emailVerified:false}});assert.match(html,/Verification Required/);assert.match(html,/verified email that received your invitation/);assert.match(html,/Verify Email<\/a>/);assert.doesNotMatch(html,/No pending connections|Enter OTP|Send OTP/);});

test('rental review and acceptance are shown while unapproved private fields never appear',()=>{const html=render({data:data([connection({propertyId:'PRIVATE-P',propertyLabel:'PRIVATE_ADDRESS',candidateUID:'PRIVATE_UID',candidateEmail:'private@email.invalid',contactE164:'+919999999999'})])});assert.match(html,/Awaiting your confirmation/);assert.match(html,/View Details/);assert.match(html,/Accept Tenancy/);assert.match(html,/aria-expanded="false"/);assert.doesNotMatch(html,/Support reference|Verification details/);assert.doesNotMatch(html,/PRIVATE_ADDRESS|PRIVATE-P|PRIVATE_UID|private@email.invalid|919999999999/);});

test('verified Owner can accept a discovered invitation without documentary approval',()=>{for(const status of ['pending_owner_acceptance','pending_owner_authorization']){const item=connection({relationship:'owner',status,propertyLabel:'Private Flat'});const closed=render({data:data([item])}),open=render({data:data([item])},item.id);assert.match(open,/Awaiting your acceptance/);assert.match(closed,/Accept Owner Connection/);const accept=[...open.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].find(match=>match[2].includes('Accept Owner Connection'));assert.ok(accept);assert.doesNotMatch(accept[1],/disabled/);assert.match(open,/Reject/);assert.doesNotMatch(open,/Approve Tenant Connection/);}});
test('Owner acceptance explains why it is unavailable and still allows rejection',()=>{const item=connection({relationship:'owner',status:'pending_owner_acceptance',acceptanceReady:false,reviewNotice:'Property identification is incomplete. Ask the tenant or support to correct it before accepting.'}),html=render({data:data([item])},item.id);assert.match(html,/Property identification is incomplete/);const accept=[...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].find(match=>match[2].includes('Accept Owner Connection'));assert.ok(accept);assert.match(accept[1],/disabled/);assert.doesNotMatch(html,/class="connectionReject" disabled/);});

test('owner approvals show only an authorized property label and do not display tenant identity fields',()=>{const html=render({data:data([connection({viewer:'owner',status:'pending_owner_authorization',propertyId:'P',propertyLabel:'Owned apartment / A204',candidateUID:'secret-uid',candidateEmail:'secret@example.invalid'})])});assert.match(html,/Owned apartment \/ A204/);assert.match(html,/Awaiting Owner Approval/);assert.match(html,/Approve Tenant Connection/);assert.match(html,/Reject/);assert.doesNotMatch(html,/secret-uid|secret@example.invalid/);});

test('accepted Owner connection leaves pending actions and does not repeat connected banners',()=>{for(const status of ['linked','pending_admin_verification']){const html=render({data:data([connection({relationship:'owner',status,accepted:true,acceptanceReady:false,propertyLabel:'Private Flat'})])});assert.equal(html,'');}});
test('connected properties use the existing Owned card and Owner menu',()=>{const hook=fs.readFileSync('src/hooks/useProperties.ts','utf8'),workspace=fs.readFileSync('src/features/properties/ManageProperty.tsx','utf8');assert.match(hook,/p\.userRole==='owner'&&p\.ownerConnectionStatus==='connected'/);assert.doesNotMatch(workspace,/aria-label="Connected Properties"|Read-only action/);assert.match(workspace,/Owner Connected/);for(const label of ['Property 360','Edit Property','PaymentsMenuItem','Request Services','Documents','Go for Renewal','Archive Property'])assert.ok(workspace.includes(label),label);});

test('linked records are absent from pending UI and rejected/expired records have no mutation actions',()=>{const html=render({data:data([connection({status:'linked',reference:'LINKED-SECRET'}),connection({id:'b'.repeat(64),reference:'rejected-ref',status:'rejected'}),connection({id:'c'.repeat(64),reference:'expired-ref',status:'expired'})])});assert.match(html,/No pending connections/);assert.match(html,/Rejected \/ Expired/);assert.match(html,/rejected-ref/);assert.match(html,/expired-ref/);assert.doesNotMatch(html,/LINKED-SECRET|Accept Tenancy|Approve Tenant Connection|Request Ownership Verification/);});

test('API failure renders an accessible retry state without presenting stale success',()=>{const html=render({isError:true,error:new Error('Connections unavailable')});assert.match(html,/role="alert"/);assert.match(html,/Connections unavailable/);assert.match(html,/>Retry<\/button>/);assert.doesNotMatch(html,/No pending connections|Confirmation saved/);});


test('tenant review makes acceptance available while explaining when the property appears',()=>{const item=connection({}),before=render({data:data([item])}),after=render({data:data([item])},item.id);assert.match(before,/Tenant connection request/);assert.match(before,/View Details/);assert.doesNotMatch(before,/Verification details|Support reference/);assert.match(before,/<button[^>]*disabled[^>]*>.*?Accept Tenancy/s);assert.match(after,/aria-expanded="true"/);const accept=[...after.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].find(match=>match[2].includes('Accept Tenancy'));assert.ok(accept);assert.doesNotMatch(accept[1],/disabled/);});
test('tenant awaiting owner approval receives a clear explanation and no repeated accept action',()=>{const html=render({data:data([connection({status:'pending_owner_authorization'})])});assert.match(html,/Your acceptance is recorded/);assert.match(html,/Waiting for owner approval/);assert.doesNotMatch(html,/Accept Tenancy/);});
test('owner can review and authorize sending an admin-created invitation',()=>{const item=connection({viewer:'owner',status:'verification_required',canAuthorizeInvitation:true,propertyLabel:'Owned property'});const html=render({data:data([item])},item.id);assert.match(html,/Authorize &amp; Send Invitation/);assert.match(html,/needs your authorization/);assert.doesNotMatch(html,/Accept Tenancy/);});

for(const count of [1,2,5])test(count+' compact cards retain reference/expiry in verification details without a nested scroller',()=>{
 const items=Array.from({length:count},(_,i)=>connection({id:String(i+1).repeat(64),reference:String(i+1).repeat(8),viewer:'owner',propertyLabel:'Long authorized property name '.repeat(12)}));const html=render({data:data(items)}),cards=[...html.matchAll(/<article\b[\s\S]*?<\/article>/g)].map(row=>row[0]);assert.equal(cards.length,count);assert.match(html,new RegExp('aria-label="'+count+' pending connections"'));
 for(const card of cards){assert.doesNotMatch(card,/Support reference|Verification details/);assert.equal((card.match(/Expires/g)||[]).length,1);assert.match(card,/dateTime="2099-01-01T00:00:00Z"/);assert.match(card,/View Details/);assert.match(card,/Reject/);}
});
test('View Details preserves accessible controls without another verification disclosure',()=>{const item=connection(),closed=render({data:data([item])}),open=render({data:data([item])},item.id);assert.match(closed,/aria-expanded="false"/);assert.match(closed,/class="connectionExpanded"[^>]*hidden=""/);assert.match(open,/aria-expanded="true"/);assert.doesNotMatch(open,/Verification details|Support reference|Connection review/);});
test('connection actions retain authenticated request and property-scoped refresh',()=>{const source=fs.readFileSync('src/features/properties/PendingConnections.tsx','utf8');assert.match(source,/connectionRequest\(action, connection\)/);assert.match(source,/propertyId\|\|'portfolio'/);assert.match(source,/contextPropertyId=/);assert.match(source,/if \(busy \|\| \(!afterReauth && \(query\.isFetching \|\| query\.isError\)\)\) return/);assert.match(source,/await act\('accept_owner_connection',item,true\)/);});
test('isolated section CSS retains readable touch targets, wrapping and natural list height',()=>{
 const css=fs.readFileSync('src/features/properties/PendingConnections.module.css','utf8');assert.match(css,/@media\(max-width:650px\)/);assert.match(css,/min-height:44px/);assert.match(css,/minmax\(0,1fr\)/);assert.match(css,/overflow-wrap:anywhere/);assert.match(css,/focus-visible/);assert.doesNotMatch(css,/overflow(?:-y)?:\s*(scroll|auto)|max-height:|position:fixed/);
});
test('failed refresh remains visible and all connection actions stay disabled',()=>{
 const html=render({data:data([connection()]),isError:true,error:new Error('Could not refresh connections')});assert.match(html,/role="alert"/);assert.match(html,/Could not refresh connections/);assert.match(html,/Retry/);assert.doesNotMatch(html,/connectionReviewToggle/);assert.match(html,/class="connectionReject" disabled=""/);
});
test('truncated and terminal-history states retain guidance without showing a pending request',()=>{
 const html=render({data:{...data([connection({status:'expired'})]),truncated:true}});assert.match(html,/No pending connections/);assert.match(html,/Showing a limited set/);assert.match(html,/Rejected \/ Expired/);assert.doesNotMatch(html,/Verification details|Accept Tenancy/);
});

test('authorized invitation is property-first with formatted canonical terms and one address',()=>{
 const html=render({data:data([connection({propertyLabel:'Willow Court / 101',review:{propertyName:'Willow Court',unitNumber:'101',address:'Example Street, Pune',category:'residential',structure:'Flat',monthlyRent:'12000',securityDeposit:'0',agreementStartDate:'2027-01-01',agreementEndDate:'2027-12-31',paymentDueDate:'5'}})])});assert.match(html,/<h3[^>]*>Willow Court \/ 101<\/h3>/);assert.match(html,/Contractual monthly rent/);assert.match(html,/12,000/);assert.match(html,/Security deposit/);assert.match(html,/01\/01\/2027/);assert.equal((html.match(/Example Street, Pune/g)||[]).length,1);assert.doesNotMatch(html,/Tenant connection request|Review this tenancy invitation/);
});
test('missing identification disables acceptance after opening verification details but still permits rejection',()=>{
 const item=connection({acceptanceReady:false,reviewNotice:'Property identification is unavailable. Contact support before accepting.'}),html=render({data:data([item])},item.id);assert.match(html,/Property identification is unavailable/);const accept=html.match(/<button[^>]*>[^<]*(?:<svg[\s\S]*?<\/svg>)?\s*Accept Tenancy<\/button>/)?.[0];assert.ok(accept);assert.match(accept,/disabled=""/);assert.doesNotMatch(html,/class="connectionReject" disabled/);
});

test('collapsed header contains only property identity and View Details; all decisions and terms are in the hidden panel',()=>{
 const item=connection({propertyLabel:'Compact home / 101',review:{propertyName:'Compact home',address:'Private Street',monthlyRent:'12000'}}),html=render({data:data([item])}),header=html.slice(html.indexOf('class="connectionTitle"'),html.indexOf('class="connectionExpanded"'));
 assert.match(header,/Compact home \/ 101/);assert.match(header,/View Details/);assert.equal((header.match(/<button/g)||[]).length,1);assert.doesNotMatch(header,/Reject|Accept Tenancy|Verification details|Support reference|Private Street|12,000|connectionStatus/);assert.match(html,/class="connectionExpanded"[^>]*hidden=""/);
 const detailsAt=html.indexOf('class="connectionExpanded"');for(const text of ['Private Street','Contractual monthly rent','Reject','Accept Tenancy'])assert.ok(html.indexOf(text)>detailsAt,text);
});
test('multiple cards can expand independently and retain View/Hide labels',()=>{
 const items=['a','b','c'].map(key=>connection({id:key.repeat(64),reference:key.repeat(8)})),html=render({data:data(items)},'',[items[0].id,items[1].id]);assert.equal((html.match(/Hide Details/g)||[]).length,2);assert.equal((html.match(/View Details/g)||[]).length,1);assert.equal((html.match(/class="connectionExpanded"[^>]*hidden=""/g)||[]).length,1);
 const source=fs.readFileSync('src/features/properties/PendingConnections.tsx','utf8'),sf=ts.createSourceFile('ui.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let callback;function walk(n){if(ts.isJsxOpeningElement(n)&&n.tagName.getText(sf)==='button'&&n.attributes.getText(sf).includes('styles.connectionExpandToggle'))callback=n.attributes.properties.find(p=>p.name?.getText(sf)==='onClick').initializer.expression.getText(sf);ts.forEachChild(n,walk);}walk(sf);assert.ok(callback);let state={};for(const item of [items[0],items[1],items[0]])new Function('setExpanded','item','return ('+callback+')')(fn=>{state=fn(state);},item)();assert.equal(state[items[0].id],false);assert.equal(state[items[1].id],true);assert.doesNotMatch(callback,/act\(|connectionRequest|apiFetch/);
});
test('expanded details allow only server-ready verified recipients to accept',()=>{const item=connection();for(const [expanded,ready,emailVerified,disabled]of [[false,true,true,true],[true,true,true,false],[true,false,true,true],[true,true,false,true]]){const html=render({data:{...data([connection({acceptanceReady:ready})]),emailVerified}},'',expanded?[item.id]:[]);const accept=[...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].find(match=>match[2].includes('Accept Tenancy'));assert.ok(accept);assert.equal(accept[1].includes('disabled'),disabled);}assert.doesNotMatch(fs.readFileSync('src/features/properties/PendingConnections.tsx','utf8'),/setReview|connectionReviewToggle|connectionGuidance/);});

test('property-scoped truncated results retain the limit warning rather than claiming an empty complete set',()=>{const html=render({data:{connections:[],emailVerified:true,truncated:true}},'',[],'P');assert.match(html,/Showing a limited set/);assert.doesNotMatch(html,/Accept Tenancy/);assert.doesNotMatch(html,/id="pending-connections"/);});
