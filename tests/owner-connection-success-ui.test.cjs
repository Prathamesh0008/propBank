const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const React=require('react');
const {act}=React;
const {createRoot}=require('react-dom/client');
const {JSDOM}=require('jsdom');
const ts=require('typescript');

const source=fs.readFileSync('src/features/properties/PendingConnections.tsx','utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const id='a'.repeat(64);

function fixture(){
 const dom=new JSDOM('<!doctype html><html><body><main><button aria-pressed="true">Owned</button><div id="root"></div></main></body></html>',{url:'http://localhost:8080/manage-property'});
 const previous={window:global.window,document:global.document,IS_REACT_ACT_ENVIRONMENT:global.IS_REACT_ACT_ENVIRONMENT};
 global.window=dom.window;global.document=dom.window.document;global.IS_REACT_ACT_ENVIRONMENT=true;
 let pendingResponse,requestCount=0,refreshCount=0;
 let connections=[{id,reference:'test',relationship:'owner',status:'pending_owner_acceptance',viewer:'candidate',version:0,acceptanceReady:true,propertyLabel:'Test property',review:{tenantName:'Test tenant'}}];
 const icon=()=>React.createElement('span');
 const dialog={
  AlertDialog:({open,children})=>open?React.createElement('div',null,children):null,
  AlertDialogContent:({children,onCloseAutoFocus,...props})=>React.createElement('div',{role:'alertdialog',...props},children),
  AlertDialogTitle:({children,...props})=>React.createElement('h2',props,children),
  AlertDialogDescription:({children,...props})=>React.createElement('p',props,children),
  AlertDialogAction:({children,onClick,...props})=>React.createElement('button',{...props,onClick},children),
 };
 const imports=name=>{
  if(name==='react'||name==='react/jsx-runtime')return require(name);
  if(name==='@/lib/email-links')return {emailConnectionTarget:()=>''};
  if(name==='@/lib/date-format')return {formatDisplayDate:()=>''};
  if(name==='@tanstack/react-query')return {useQuery:()=>({data:{connections,emailVerified:true,truncated:false},isFetching:false,isError:false,isLoading:false,refetch:async()=>({isError:false})}),useQueryClient:()=>({invalidateQueries:async({queryKey})=>{if(queryKey[0]==='relationshipLinks'){refreshCount++;connections=[];}}})};
  if(name==='lucide-react')return new Proxy({},{get:()=>icon});
  if(name==='@/contexts/AuthContext')return {useAuth:()=>({user:{uid:'owner',email:'owner@test.invalid',emailVerified:true}})};
  if(name==='@/ui/alert-dialog')return dialog;
  if(name==='@/lib/api-client')return {apiFetch:()=>{requestCount++;return new Promise(resolve=>{pendingResponse=resolve;});}};
  if(name==='@/lib/relationship-discovery')return {runRelationshipDiscovery:async()=>{}};
  if(name==='@/lib/navigation')return {Link:({to,children,...props})=>React.createElement('a',{href:to,...props},children)};
  if(name==='@/lib/relationship-link-state')return {CONNECTION_LABELS:{pending_owner_acceptance:'Pending'},connectionPending:status=>status==='pending_owner_acceptance'};
  if(name.endsWith('.module.css'))return {default:{}};
  throw Error('Unexpected import '+name);
 };
 const module={exports:{}};new Function('require','module','exports',compiled)(imports,module,module.exports);
 const root=createRoot(document.getElementById('root'));
 const click=async text=>{const button=[...document.querySelectorAll('button')].find(node=>node.textContent.includes(text));assert.ok(button,'Button missing: '+text);await act(async()=>{button.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true}));});};
 const setup=async()=>{await act(async()=>root.render(React.createElement(module.exports.default)));await click('View Details');};
 const finish=async response=>{await act(async()=>{pendingResponse(response);await new Promise(resolve=>setImmediate(resolve));});};
 const cleanup=async()=>{await act(async()=>root.unmount());dom.window.close();Object.assign(global,previous);};
 return {setup,click,finish,cleanup,requests:()=>requestCount,refreshes:()=>refreshCount,dialog:()=>document.querySelector('[role="alertdialog"]'),html:()=>document.body.textContent};
}

test('Owner success popup appears only after confirmed persistence and refreshes connections once',async()=>{
 const h=fixture();try{await h.setup();await h.click('Accept Owner Connection');assert.equal(h.dialog(),null);assert.equal(h.requests(),1);await h.finish(Response.json({success:true,status:'linked'}));assert.match(h.dialog()?.textContent||'',/Owner Connection Accepted!/);assert.match(h.dialog()?.textContent||'',/The tenant has been notified/);assert.equal(h.refreshes(),1);await h.click('Done');assert.equal(h.dialog(),null);}finally{await h.cleanup();}
});
test('Owner acceptance failure never shows success',async()=>{
 const h=fixture();try{await h.setup();await h.click('Accept Owner Connection');await h.finish(Response.json({message:'Invitation changed'},{status:409}));assert.equal(h.dialog(),null);assert.match(h.html(),/Invitation changed/);assert.equal(h.refreshes(),0);}finally{await h.cleanup();}
});
test('a response without confirmed linked status never shows success',async()=>{
 const h=fixture();try{await h.setup();await h.click('Accept Owner Connection');await h.finish(Response.json({success:true,status:'pending_owner_acceptance'}));assert.equal(h.dialog(),null);assert.match(h.html(),/not confirmed/);assert.equal(h.refreshes(),0);}finally{await h.cleanup();}
});
test('two same-tick Owner clicks send one request while pending',async()=>{
 const h=fixture();try{await h.setup();const button=[...document.querySelectorAll('button')].find(node=>node.textContent.includes('Accept Owner Connection'));assert.ok(button);await act(async()=>{button.click();button.click();});assert.equal(h.requests(),1);await h.finish(Response.json({success:true,status:'linked'}));}finally{await h.cleanup();}
});
