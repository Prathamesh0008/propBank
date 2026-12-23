const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {JSDOM}=require('jsdom');
const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'http://localhost:8080/add-property?as=owner&type=residential',pretendToBeVisual:true});
for(const key of ['window','document','navigator','HTMLElement','HTMLInputElement','HTMLFormElement','HTMLOptionElement','SVGElement','HTMLSelectElement','HTMLTextAreaElement','HTMLButtonElement','Element','Node','NodeFilter','Event','MouseEvent','KeyboardEvent','CustomEvent','MutationObserver','DocumentFragment','getComputedStyle','File','FileList'])Object.defineProperty(global,key,{value:key==='getComputedStyle'?dom.window.getComputedStyle.bind(dom.window):dom.window[key],configurable:true,writable:true});
global.CSS=dom.window.CSS||{escape:value=>String(value).replace(/[^a-zA-Z0-9_-]/g,character=>'\\'+character)};
global.IS_REACT_ACT_ENVIRONMENT=true;
global.requestAnimationFrame=fn=>setTimeout(fn,0);global.cancelAnimationFrame=clearTimeout;dom.window.requestAnimationFrame=global.requestAnimationFrame;
dom.window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
dom.window.HTMLElement.prototype.scrollIntoView=function(){};
dom.window.HTMLElement.prototype.getClientRects=function(){return [{}];};
global.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client');
const sleep=()=>new Promise(resolve=>setTimeout(resolve,8));
async function settle(fn=()=>{}){await act(async()=>{await fn();await sleep();});}
async function mount(role='owner',category='residential',options={}){
 dom.window.history.replaceState(null,'',`/add-property?as=${role}&type=${category}`);
 const errors=[],originalError=console.error;console.error=(...args)=>errors.push(args.map(String).join(' '));
 const calls=[],storage=[],messages=[],navigation=[],cache=new Map(),user={uid:role,email:`${role}@test.invalid`,displayName:'Fixture Tenant'},state={failStage:'',pause:null};
 const client={invalidateQueries:async()=>{}},toast=value=>messages.push(value),navigate=value=>navigation.push(value);
 const apiFetch=async(url,init={})=>{calls.push({url,init});if(String(url).includes('/users/'))return Response.json({user:{role:'individual'}});if(url==='/api/upload/property-image'){if(state.failStage===init.method)return Response.json({success:false,message:'Fixture '+init.method+' upload failure'},{status:400});return Response.json(init.method==='POST'?{success:true,id:'image-'+calls.length,uploadUrl:'https://storage.test.invalid/upload',headers:{'Content-Type':'image/png','Cache-Control':'private, no-store','If-None-Match':'*'}}:{success:true,url:'/api/media/verified-'+calls.length});}if(String(url).endsWith('/properties')&&init.method==='POST')return Response.json({success:true,property:{id:'FIXTURE_SAVED'}});throw Error('Unexpected mock API call '+url);};
 const storageFetch=async(url,init)=>{storage.push({url,init});if(state.pause)await state.pause;if(state.failStage==='PUT')return new Response('',{status:403});if(state.failStage==='network')throw Error('Fixture CORS/network failure');return new Response('',{status:200});};
 function load(file){file=path.resolve(file);if(cache.has(file))return cache.get(file);const exports={};cache.set(file,exports);const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:99,module:1,jsx:4,esModuleInterop:true}}).outputText;const scoped=name=>{
  if(name.endsWith('.css'))return {__esModule:true,default:new Proxy({},{get:(_,key)=>String(key)})};
  if(name==='@/lib/api-client')return {apiFetch};
  if(name==='@/lib/navigation')return {useNavigate:()=>navigate,useSearchParams:()=>[new URLSearchParams(dom.window.location.search)]};
  if(name==='@/contexts/AuthContext')return {useAuth:()=>({user,fileAccess:{readyRevision:0}})};
  if(name==='react-hook-form'){const library=require(name);return {...library,useForm:(...args)=>{const options=args[0],resolver=options?.resolver;state.validationCalls??=[];const form=library.useForm(resolver?{...options,resolver:(...input)=>{state.validationCalls.push({names:input[2]?.names,propertyTitle:input[0].propertyTitle});return resolver(...input);}}:options);state.form=form;return form;}};}
  if(name==='@tanstack/react-query')return {useQueryClient:()=>client};
  if(name==='@/hooks/use-toast')return {useToast:()=>({toast})};
  if(name==='@/firebase'||name==='../../firebase')return {auth:{currentUser:user}};
  if(name.startsWith('@/')||name.startsWith('.')){const base=name.startsWith('@/')?path.resolve('src',name.slice(2)):path.resolve(path.dirname(file),name);for(const extension of ['.tsx','.ts','/index.tsx','/index.ts'])if(fs.existsSync(base+extension))return load(base+extension);}
  return require(name);
 };new Function('require','exports','fetch','process',code)(scoped,exports,storageFetch,{env:{...process.env,NODE_ENV:options.nodeEnv||process.env.NODE_ENV}});return exports;}
 const Component=load(`src/features/properties/${role==='owner'?'AddPropertyForm':'TenantPropertyForm'}.tsx`).default,Feedback=load('src/components/FormValidationFeedback.tsx').default;
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 await settle(()=>root.render(React.createElement(React.Fragment,null,React.createElement(Feedback),React.createElement(Component,{category}))));await settle();
 function control(label){const node=[...container.querySelectorAll('label')].find(node=>node.textContent.replace(/\s+/g,' ').trim().toLowerCase().startsWith(label.toLowerCase()));if(!node)throw Error('No label '+label);return node.control||node.querySelector('input,textarea,select,button[role="combobox"]')||document.getElementById(node.htmlFor);}
 async function value(control,value,event='input'){await settle(()=>{const prototype=control.tagName==='SELECT'?HTMLSelectElement.prototype:control.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(prototype,'value').set.call(control,value);control.dispatchEvent(new Event(event,{bubbles:true}));});}
 async function type(control,text){control.focus();for(const char of text){await value(control,control.value+char);if(document.activeElement!==control)throw Error('Focus left '+(control.name||control.id)+' after '+JSON.stringify(control.value));}}
 async function choose(control,text){if(control.tagName==='SELECT'){await value(control,text,'change');return;}await settle(()=>control.click());const option=[...document.querySelectorAll('[role="option"]')].find(node=>node.textContent.trim()===text);if(!option)throw Error('No option '+text);await settle(()=>option.click());}
 async function file(input,files){await settle(()=>{Object.defineProperty(input,'files',{value:files,configurable:true});input.dispatchEvent(new Event('change',{bubbles:true}));});}
 return {container,root,calls,storage,messages,navigation,state,user,errors,control,value,type,choose,file,settle,load,unmount:async()=>{await settle(()=>root.unmount());container.remove();console.error=originalError;}};
}
module.exports={mount,settle,dom};
