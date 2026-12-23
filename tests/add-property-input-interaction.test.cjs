const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const React=require('react');

// Run the actual validity hook and application's actual global validation listener
// together, with native validity/event semantics and a deterministic RAF queue.
function interactionFixture(){
  const callbacks=new Map(),frames=new Map(),nodes=new Map();let frameId=0,active=null,invalidEvents=0,checkCalls=0,valid=false,cleanup;
  const effects=[];
  class Element {
    constructor(name,type='text',required=false){this.name=this.id=name;this.type=type;this.required=required;this.value='';this.checked=false;this.disabled=false;this.readOnly=false;this.style={};this.attrs={name};this.ownerDocument=document;}
    get willValidate(){return !this.disabled&&!this.readOnly&&this.type!=='hidden';}
    get validity(){return {valid:!this.willValidate||!this.required||(this.type==='checkbox'?this.checked:!!this.value)};}
    get validationMessage(){return this.validity.valid?'':'Please fill out this field.';}
    checkValidity(){checkCalls++;if(!this.validity.valid){invalidEvents++;document.emit('invalid',this);return false;}return true;}
    hasAttribute(name){return name in this.attrs;}
    getAttribute(name){return this.attrs[name]||null;}
    setAttribute(name,value){this.attrs[name]=String(value);}
    removeAttribute(name){delete this.attrs[name];}
    getClientRects(){return [{}];}
    matches(selector){return selector.includes(':disabled')?this.disabled:selector.includes('input');}
    closest(selector){return selector==='form,[data-form-validation-root]'?form:null;}
    insertAdjacentElement(where,node){nodes.set(node.id,node);}
    scrollIntoView(){}
    focus(){active=this;}
  }
  const document={
    addEventListener(type,fn){const group=callbacks.get(type)||new Set();group.add(fn);callbacks.set(type,group);},
    removeEventListener(type,fn){callbacks.get(type)?.delete(fn);},
    emit(type,target){for(const fn of callbacks.get(type)||[])fn({type,target,preventDefault(){}});},
    getElementById(id){return nodes.get(id)||null;},
    createElement(){const attrs={};return {id:'',textContent:'',setAttribute(name,value){attrs[name]=value;},getAttribute(name){return attrs[name]||null;},remove(){nodes.delete(this.id);}};},
  };
  const listeners=new Map(),form={
    ownerDocument:document,summary:null,
    addEventListener(type,fn){listeners.set(type,fn);},removeEventListener(type){listeners.delete(type);},
    querySelectorAll(){return this.elements;},querySelector(){return this.summary;},prepend(node){this.summary=node;node.remove=()=>this.summary=null;},
    checkValidity(){return this.elements.map(control=>control.checkValidity()).every(Boolean);},
    elements:[],
  };
  form.elements=[new Element('propertyTitle','text',true),new Element('location','text',true),new Element('structure','select-one',true),new Element('accepted','checkbox',true),new Element('specificComments','textarea')];
  for(const element of form.elements)element.form=form;
  const react={...React,useEffect:fn=>effects.push(fn),useState:()=>[valid,value=>valid=value]};
  const cache=new Map(),context=vm.createContext({console,HTMLElement:Element,document,window:{matchMedia:()=>({matches:true})},requestAnimationFrame:fn=>{frames.set(++frameId,fn);return frameId;},cancelAnimationFrame:id=>frames.delete(id)});
  function load(file){if(cache.has(file))return cache.get(file);const exports={};cache.set(file,exports);const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:99,module:1,jsx:4,esModuleInterop:true}}).outputText;const requireLocal=name=>name==='react'?react:name==='react/jsx-runtime'?require(name):name.endsWith('.css')?{}:name==='@/lib/form-feedback'?load('src/lib/form-feedback.ts'):require(name);vm.runInContext('(function(require,exports){'+code+'\n})',context)(requireLocal,exports);return exports;}
  const feedback=load('src/components/FormValidationFeedback.tsx');feedback.default();effects.splice(0).forEach(fn=>fn());
  const ui=load('src/features/properties/SinglePagePropertyForm.tsx'),ref={current:form};
  const flush=()=>{while(frames.size){const work=[...frames.values()];frames.clear();work.forEach(fn=>fn());}};
  const render=()=>{cleanup?.();ui.usePropertyFormValidity(ref);cleanup=effects.splice(0).map(fn=>fn()).find(Boolean);flush();};
  const input=(field,value,event='input')=>{active=field;if(field.type==='checkbox')field.checked=value;else field.value=value;document.emit(event,field);listeners.get(event)?.({type:event,target:field});render();};
  return {ui,form,render,flush,input,focus:field=>field.focus(),active:()=>active,valid:()=>valid,invalidEvents:()=>invalidEvents,checkCalls:()=>checkCalls,blur:field=>{listeners.get('focusout')?.({target:field});flush();}};
}

for(const role of ['Owner','Tenant'])test(`${role}: typing and rerenders retain focus and full text while other required fields are empty`,()=>{
  const app=interactionFixture(),name=app.form.elements[0];app.render();app.focus(name);
  for(const char of 'PropBank Home'){app.input(name,name.value+char);assert.equal(app.active(),name,'typing must not focus another unfinished field');}
  assert.equal(name.value,'PropBank Home');assert.equal(app.invalidEvents(),0);assert.equal(app.checkCalls(),0,'passive checks must not dispatch native invalid events');assert.equal(app.valid(),false);
});

test('selection, checkboxes, textarea edits and conditional required fields preserve values and validity',()=>{
  const app=interactionFixture(),[name,address,type,checkbox,notes]=app.form.elements;app.render();app.input(name,'Home');app.input(address,'Pune');
  app.input(type,'Apartment','change');app.input(checkbox,true,'change');assert.equal(app.valid(),true);assert.equal(app.active(),checkbox);
  for(const char of 'Two lines\nMore detail'){app.input(notes,notes.value+char);assert.equal(app.active(),notes);}
  assert.equal(notes.value,'Two lines\nMore detail');assert.equal(type.value,'Apartment');assert.equal(checkbox.checked,true);
  // Reuse a mounted control to model a conditionally enabled required field.
  notes.required=true;app.input(notes,'');assert.equal(app.valid(),false);app.input(notes,'Details retained');assert.equal(app.valid(),true);
  app.input(checkbox,false,'change');assert.equal(app.valid(),false);assert.equal(app.active(),checkbox);assert.equal(app.invalidEvents(),0);
});

test('inline blur errors do not steal focus, disabled fields are ignored, and submit validation remains active',()=>{
  const app=interactionFixture(),[name,address]=app.form.elements;app.render();app.focus(name);app.blur(address);assert.equal(app.active(),name);assert.equal(address.getAttribute('aria-invalid'),'true');
  app.form.elements.forEach(control=>control.disabled=true);app.render();assert.equal(app.valid(),true);
  address.disabled=false;app.render();assert.equal(app.valid(),false);assert.equal(app.invalidEvents(),0);
  // Explicit submit-time validation still fires the shared feedback/focus path.
  assert.equal(app.form.checkValidity(),false);app.flush();assert.equal(app.active(),address);assert.ok(app.invalidEvents()>0);
});

test('section projection keeps control keys, types and controlled bindings stable across rerenders and conditional siblings',()=>{
  const app=interactionFixture(),panel=()=>null,field=()=>null;
  function project(value,conditional){const original=[React.createElement(panel,{key:'basics',number:1},false,React.createElement('div',null,React.createElement(field,{name:'propertyTitle',value,onChange(){}}),conditional&&React.createElement(field,{name:'configuration',value:'2 BHK'}))),React.createElement(panel,{key:'more',number:4},React.createElement('textarea',{key:'comments','data-client-section':6,value,onChange(){}}))];return [1,6].flatMap(section=>app.ui.projectPropertySection(original,section,{panel,field}));}
  function paths(nodes,path=''){return React.Children.toArray(nodes).flatMap(node=>{if(!React.isValidElement(node))return [];const next=path+'/'+node.key;return node.type===field||node.type==='textarea'?[{path:next,type:node.type,name:node.props.name||'specificComments',value:node.props.value,onChange:node.props.onChange}]:paths(node.props.children,next);});}
  const before=paths(project('P',false)),after=paths(project('PropBank',true));for(const control of before){const updated=after.find(candidate=>candidate.name===control.name);assert.equal(updated.path,control.path);assert.equal(updated.type,control.type);assert.equal(updated.value,'PropBank');assert.equal(typeof updated.onChange,'function');}
});
