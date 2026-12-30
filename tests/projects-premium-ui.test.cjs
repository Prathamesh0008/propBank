const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const cache=new Map();
function load(file,reactOverride){
 file=path.resolve(file);if(!reactOverride&&cache.has(file))return cache.get(file);
 const output={},compiled=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 if(!reactOverride)cache.set(file,output);
 new Function('require','exports',compiled)(id=>{
  if(id==='react')return reactOverride||React;
  if(id==='next/navigation')return {useParams:()=>({projectId:'project-one'})};
  if(id==='next/link')return {__esModule:true,default:({href,children,...rest})=>React.createElement('a',{...rest,href},children)};
  if(id.endsWith('.module.css'))return {__esModule:true,default:new Proxy({},{get:(_,key)=>String(key)})};
  if(id.includes('SessionMediaImage'))return {__esModule:true,default:props=>React.createElement('img',props)};
  if(id.startsWith('@/')||id.startsWith('.')){const base=id.startsWith('@/')?path.resolve('src',id.slice(2)):path.resolve(path.dirname(file),id);return load(fs.existsSync(base+'.tsx')?base+'.tsx':base+'.ts');}
  return require(id);
 },output);return output;
}
const ui=name=>load('src/features/projects/'+name+'.tsx');
const fixture=()=>({id:'project-one',name:'Example Heights',developerName:'Example Developer',category:'mixed_use',categories:['residential','commercial'],constructionStatus:'under_construction',description:'A real description supplied by Admin.',location:{state:'Maharashtra',city:'Pune',locality:'Central'},phases:[{id:'one',name:'Phase 1',registrationType:'registered',registrationNumber:'REG-ONE',exemptionReason:'',possessionDate:'2028-01-01'},{id:'two',name:'Phase 2',registrationType:'exempt',registrationNumber:'',exemptionReason:'Recorded exemption',possessionDate:'2029-01-01'}],configurations:[{id:'home',category:'residential',unitType:'2 BHK',phaseId:'one',carpetArea:700,areaUnit:'sq_ft',minimumPrice:5000000,maximumPrice:6000000,availability:'available'},{id:'shop',category:'commercial',unitType:'Shop',phaseId:'two',carpetArea:300,areaUnit:'sq_ft',minimumPrice:3000000,maximumPrice:0,availability:'unavailable'}],media:[{kind:'cover',url:'/api/projects/project-one/media/cover'},{kind:'gallery',url:'/api/projects/project-one/media/gallery'},{kind:'floor_plan',url:'/api/projects/project-one/media/plan',configurationId:'home'},{kind:'exemption_evidence',url:'/private-evidence',phaseId:'two'},{kind:'brochure',url:'/unreviewed-brochure',brochureReviewed:false},{kind:'brochure',url:'/api/projects/project-one/media/brochure',brochureReviewed:true}],amenities:['Lift','Parking']});
function harness(name,props={},overrides={}){
 const state=[],refs=[];let si=0,ri=0,tree;
 const hooks={...React,useEffect(){},useState:initial=>{const index=si++;if(!(index in state))state[index]=Object.hasOwn(overrides,index)?overrides[index]:typeof initial==='function'?initial():initial;return[state[index],value=>state[index]=typeof value==='function'?value(state[index]):value];},useRef:initial=>{const index=ri++;return refs[index]||(refs[index]={current:initial});}};
 const Component=load('src/features/projects/'+name+'.tsx',hooks)[name==='ProjectImage'?'ProjectImage':'default'];
 const render=()=>{si=0;ri=0;tree=Component(props);return tree;};
 function all(predicate){const result=[];function visit(node){if(!node||typeof node!=='object')return;if(predicate(node))result.push(node);for(const child of React.Children.toArray(node.props?.children))visit(child);}visit(tree);return result;}
 render();return {render,all,find:predicate=>all(predicate)[0],html:()=>renderToStaticMarkup(tree),state};
}
function listing(items=[],options={}){return harness('ProjectsSearch',{}, {1:items,5:false,...options});}

test('listing presents only matched Mixed-Use configuration prices with both contextual actions',()=>{
 const p=fixture();p.matchingConfigurationIds=['home'];const html=listing([p]).html();
 assert.match(html,/<h1>New Projects<\/h1>/);assert.match(html,/50,00,000/);assert.match(html,/60,00,000/);assert.doesNotMatch(html,/30,00,000/);assert.match(html,/View Details/);assert.match(html,/\/projects\/project-one#project-enquiry/);assert.match(html,/REG-ONE/);assert.doesNotMatch(html,/Recorded exemption|unreviewed-brochure|private-evidence/);
});
test('listing and details show each matching unit carpet range, equal values and legacy single areas',()=>{
 const p=fixture();p.configurations[0].startingCarpetArea=650.25;p.configurations[0].endingCarpetArea=850.75;p.matchingConfigurationIds=['home'];
 const card=listing([p]).html();assert.match(card,/650\.25 – 850\.75 sq\. ft\./);assert.doesNotMatch(card,/300 sq\. ft\./);
 const details=renderToStaticMarkup(React.createElement(ui('ProjectShowcase').default,{project:p}));assert.match(details,/650\.25 – 850\.75 sq\. ft\./);assert.match(details,/300 sq\. ft\./);
 p.configurations[0].endingCarpetArea=650.25;const equal=renderToStaticMarkup(React.createElement(ui('ProjectShowcase').default,{project:p}));assert.match(equal,/650\.25 sq\. ft\./);assert.doesNotMatch(equal,/650\.25 – 650\.25/);
});
test('essential search controls stay visible and advanced filters remain disclosed',()=>{
 const html=listing().html();assert.match(html,/data-demo-autofill="off"/);assert.match(html,/Project or location/);assert.match(html,/<label>Starting Price<select/);assert.match(html,/<label>Ending Price<select/);assert.match(html,/<details[^>]*><summary>[\s\S]*?More filters<\/summary>/);assert.match(html,/Minimum carpet area/);assert.match(html,/Sort by/);assert.match(html,/No projects available right now/);
});
test('loading, incomplete scans and sorting errors are explicit without invented result counts',()=>{
 assert.match(listing([],{5:true}).html(),/role="status"/);assert.match(listing([],{3:true}).html(),/Continue to check more projects/);
 const error=listing([],{4:'Name and price sorting are temporarily unavailable. Choose Default order.'}).html();assert.match(error,/role="alert"/);assert.match(error,/Choose Default order/);assert.match(error,/Try again/);assert.doesNotMatch(error,/No projects available right now/);
});
test('public showcase keeps one main Contact action and structured truthful configuration/legal data',()=>{
 const html=renderToStaticMarkup(React.createElement(ui('ProjectShowcase').default,{project:fixture()}));
 assert.equal((html.match(/>Contact PropBank<\/a>/g)||[]).length,1);assert.match(html,/role="table"/);assert.match(html,/scope="col">Carpet area/);assert.match(html,/Unavailable/);assert.match(html,/60,00,000/);assert.match(html,/Jan 2028/);assert.match(html,/Jan 2029/);assert.match(html,/Phase 2/);assert.match(html,/not independently verified by PropBank/);assert.match(html,/Recorded exemption/);assert.doesNotMatch(html,/private-evidence|unreviewed-brochure/);assert.match(html,/Download brochure/);
});
test('empty descriptions, amenities and floor plans do not create empty sections',()=>{
 const p=fixture();p.description='  ';p.amenities=[];p.media=[];const html=renderToStaticMarkup(React.createElement(ui('ProjectShowcase').default,{project:p}));assert.doesNotMatch(html,/<h2>Overview|<h2>Amenities|<h2>Floor plans|<h2>Project brochure/);assert.match(html,/Image unavailable/);
});
test('one-image galleries have no redundant navigation; multi-image galleries have labelled thumbnails',()=>{
 const Gallery=ui('ProjectGallery').default,one=renderToStaticMarkup(React.createElement(Gallery,{name:'Example',photos:[{url:'/one'}]})),many=renderToStaticMarkup(React.createElement(Gallery,{name:'Example',photos:[{url:'/one'},{url:'/two'}]}));assert.doesNotMatch(one,/View photo/);assert.match(many,/aria-label="View photo 2"/);assert.match(many,/aria-pressed="true"/);
});
test('gallery thumbnail and arrow-key interactions select approved URLs without navigation or requests',()=>{
 const Gallery=harness('ProjectGallery',{name:'Example',photos:[{url:'/approved/one'},{url:'/approved/two'}]});Gallery.find(node=>node.props?.['aria-label']==='View photo 2').props.onClick();Gallery.render();assert.equal(Gallery.find(node=>node.props?.eager===true).props.src,'/approved/two');let prevented=false;Gallery.find(node=>node.props?.['aria-label']==='View photo 2').props.onKeyDown({key:'ArrowLeft',preventDefault(){prevented=true;}});Gallery.render();assert.ok(prevented);assert.equal(Gallery.find(node=>node.props?.eager===true).props.src,'/approved/one');
});
test('portrait orientation is measured from natural dimensions and broken images show a neutral fallback',()=>{
 const hooksState=[];let index=0;const hooks={...React,useEffect(){},useState:initial=>{const i=index++;if(!(i in hooksState))hooksState[i]=initial;return[hooksState[i],value=>hooksState[i]=value];}};
 const Image=load('src/features/projects/ProjectGallery.tsx',hooks).ProjectImage;const props={src:'/approved/photo',alt:'Project photo'};let tree=Image(props);tree.props.children.props.onLoad({currentTarget:{naturalWidth:400,naturalHeight:800}});index=0;tree=Image(props);assert.equal(tree.props['data-orientation'],'portrait');tree.props.children.props.onLoad({currentTarget:{naturalWidth:1600,naturalHeight:900}});index=0;tree=Image(props);assert.equal(tree.props['data-orientation'],'landscape');tree.props.children.props.onError();index=0;tree=Image(props);const html=renderToStaticMarkup(tree);assert.match(html,/Image unavailable/);assert.doesNotMatch(html,/<img/);
});
test('enquiry preserves optional fields, configuration attribution and a single demo-free submission flow',()=>{
 const p=fixture(),html=renderToStaticMarkup(React.createElement(ui('ProjectEnquiry').default,{id:p.id,configurations:p.configurations,phases:p.phases}));assert.match(html,/data-demo-autofill="off"/);assert.equal((html.match(/type="submit"/g)||[]).length,1);assert.match(html,/Commercial.*Shop.*Phase 2/);assert.match(html,/optional/);assert.doesNotMatch(html,/Fill Demo Data|builderPhone|builderEmail/);
});
test('enquiry retry retains entered values and the same idempotency key until server-confirmed success',async()=>{
 const p=fixture(),form=harness('ProjectEnquiry',{id:p.id,configurations:p.configurations,phases:p.phases},{0:'visit',1:'Customer',2:'9876543210',5:'home'}),original=global.fetch,calls=[];let success=false;
 global.fetch=async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify(success?{success:true}:{message:'Please try again.'}),{status:success?201:503,headers:{'Content-Type':'application/json'}});};
 try{await form.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});form.render();assert.equal(form.find(n=>n.type==='input'&&n.props.name==='name').props.value,'Customer');assert.match(form.html(),/Please try again/);assert.doesNotMatch(form.html(),/Enquiry submitted/);success=true;await form.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});form.render();assert.match(form.html(),/Enquiry submitted/);assert.equal(calls.length,2);assert.equal(calls[0].options.headers['Idempotency-Key'],calls[1].options.headers['Idempotency-Key']);assert.equal(calls[0].url,'/api/projects/project-one/enquiries');assert.deepEqual(JSON.parse(calls[0].options.body),{type:'visit',name:'Customer',phone:'9876543210',email:'',message:'',configurationId:'home'});}finally{global.fetch=original;}
});
test('mobile source styles contain images, stack comparisons and retain reduced-motion behavior',()=>{
 const css=fs.readFileSync('src/features/projects/Projects.module.css','utf8');assert.match(css,/grid-template-areas:"unit unit" "area availability" "price price"/);assert.match(css,/galleryPhoto>img\{object-fit:contain/);assert.match(css,/\[data-orientation=portrait\]/);assert.match(css,/prefers-reduced-motion:reduce/);const details=fs.readFileSync('src/features/projects/ProjectDetails.tsx','utf8');assert.match(details,/window.location.hash!=='.*project-enquiry'/);assert.match(details,/requestAnimationFrame\(focusProjectEnquiry\)/);assert.match(details,/addEventListener\('hashchange',focus\)/);assert.match(details,/removeEventListener\('hashchange',focus\)/);
});

test('details showcase and enquiry have distinct sibling keys while resetting per project',()=>{
 const details=harness('ProjectDetails',{}, {0:fixture()}),fragment=details.find(node=>node.type===React.Fragment),children=React.Children.toArray(fragment.props.children);assert.equal(children.length,2);assert.equal(new Set(children.map(child=>child.key)).size,2);
});

test('pagination follows server hasMore and current page, never the batch size',()=>{
 assert.doesNotMatch(listing([fixture()]).html(),/aria-label="Project results pages"/);
 assert.doesNotMatch(listing([]).html(),/aria-label="Project results pages"/);
 assert.match(listing([],{3:true}).html(),/aria-label="Project results pages"/);
 assert.match(listing([fixture()],{2:2,3:false}).html(),/aria-label="Project results pages"/);
 assert.match(listing([],{2:3,3:false}).html(),/Previous/);
});
test('Admin description is displayed verbatim, including incomplete content, and blank content stays hidden',()=>{
 const p=fixture();p.description='We are Builder for';const html=renderToStaticMarkup(React.createElement(ui('ProjectShowcase').default,{project:p}));assert.match(html,/>We are Builder for<\/p>/);assert.match(html,/<h2>Overview/);
 p.description='\n  ';assert.doesNotMatch(renderToStaticMarkup(React.createElement(ui('ProjectShowcase').default,{project:p})),/<h2>Overview/);
});
test('final spacing is limited to compact sections and mobile secondary copy is readable',()=>{
 const css=fs.readFileSync('src/features/projects/Projects.module.css','utf8');assert.match(css,/@media\(min-width:901px\)\{\.compactSection\{padding-block:20px\}/);assert.match(css,/font-size:14px;color:#526176;line-height:1\.6/);
 const html=renderToStaticMarkup(React.createElement(ui('ProjectShowcase').default,{project:fixture()}));assert.equal((html.match(/detailSection compactSection/g)||[]).length,4);
});
