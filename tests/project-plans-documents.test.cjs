const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
const {isolated,users,request,route,context}=require('./fixtures/native-server.cjs');

const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const baseDraft=(extra={})=>({
 name:'Emerald Towers',
 developerName:'Apex Builders',
 category:'residential',
 categories:['residential'],
 constructionStatus:'under_construction',
 description:'Spacious homes near the park.',
 location:{state:'Maharashtra',city:'Pune',locality:'Baner',address:'Plot 12',pincode:'411045',mapUrl:''},
 phases:[{id:'p1',name:'Phase 1',registrationType:'registered',registrationNumber:'P52100001234',exemptionReason:'',constructionStatus:'under_construction',possessionDate:'2028-06-30',towers:2,floors:14,units:112}],
 configurations:[
  {id:'u1',category:'residential',unitType:'2 BHK',startingCarpetArea:750,endingCarpetArea:820,minimumPrice:8500000,maximumPrice:9500000,availability:'available',phaseId:'p1'},
  {id:'u2',category:'residential',unitType:'3 BHK',startingCarpetArea:1100,endingCarpetArea:1250,minimumPrice:12500000,maximumPrice:14500000,availability:'limited',phaseId:'p1'},
 ],
 amenities:['Gym'],
 media:[],
 ...extra,
});

function loadShowcase(project){
 const out={};
 const css={__esModule:true,default:new Proxy({},{get:(_,k)=>String(k)})};
 const mod=file=>ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const domain=isolated().load('@/lib/new-project-domain');
 const loadFile=file=>{const m={};new Function('exports','require',mod(file))(m,name=>{
  if(name==='react')return React;
  if(name==='@/lib/new-project-domain')return domain;
  if(name==='./ProjectPresentation')return loadFile('src/features/projects/ProjectPresentation.tsx');
  if(name==='./ProjectGallery')return loadFile('src/features/projects/ProjectGallery.tsx');
  if(name==='./ProjectConstructionProgress')return {__esModule:true,default:()=>null};
  if(name==='@/components/SessionMediaImage')return {__esModule:true,default:props=>React.createElement('img',props)};
  if(name.endsWith('.css'))return css;
  return require(name);
 });return m;};
 const Showcase=loadFile('src/features/projects/ProjectShowcase.tsx').default;
 return renderToStaticMarkup(React.createElement(Showcase,{project}));
}

test('domain allows multiple floor plans per unit, validates exact carpet area against range, and enforces approval review',()=>{
 const {projectDraftSchema}=isolated().load('@/lib/new-project-domain');
 const valid=projectDraftSchema.safeParse(baseDraft({media:[
  {url:`/api/media/${uuid(1)}`,kind:'cover',configurationId:'',phaseId:'',brochureReviewed:false},
  {url:`/api/media/${uuid(2)}`,kind:'floor_plan',configurationId:'u1',phaseId:'',brochureReviewed:false,title:'Type A East',exactCarpetArea:780.5,description:'Corner layout',fileType:'image'},
  {url:`/api/media/${uuid(3)}#file.pdf`,kind:'floor_plan',configurationId:'u1',phaseId:'',brochureReviewed:false,title:'Type B West',exactCarpetArea:820,fileType:'pdf'},
  {url:`/api/media/${uuid(4)}#file.pdf`,kind:'master_layout_plan',configurationId:'',phaseId:'p1',brochureReviewed:false,title:'Master Plan 2026',fileType:'pdf'},
  {url:`/api/media/${uuid(5)}#file.pdf`,kind:'rera_certificate',configurationId:'',phaseId:'p1',brochureReviewed:false,title:'RERA Cert',issuingAuthority:'MahaRERA',referenceNumber:'P52100001234',issueDate:'2026-01-15',approvalScope:'Towers A and B',documentReviewed:false,publicApproved:false,fileType:'pdf'},
 ]}));
 assert.equal(valid.success,true);

 // Exact carpet area outside unit range rejected
 const outOfRange=projectDraftSchema.safeParse(baseDraft({media:[
  {url:`/api/media/${uuid(2)}`,kind:'floor_plan',configurationId:'u1',phaseId:'',brochureReviewed:false,exactCarpetArea:900},
 ]}));
 assert.equal(outOfRange.success,false);

 // publicApproved without documentReviewed rejected
 const unreviewedPublic=projectDraftSchema.safeParse(baseDraft({media:[
  {url:`/api/media/${uuid(5)}#file.pdf`,kind:'rera_certificate',configurationId:'',phaseId:'p1',brochureReviewed:false,documentReviewed:false,publicApproved:true},
 ]}));
 assert.equal(unreviewedPublic.success,false);

 // Invalid external URL rejected
 const external=projectDraftSchema.safeParse(baseDraft({media:[
  {url:'https://evil.example/file.pdf',kind:'master_layout_plan',configurationId:'',phaseId:'',brochureReviewed:false},
 ]}));
 assert.equal(external.success,false);

 // Legacy project without new optional fields stays valid
 assert.equal(projectDraftSchema.safeParse(baseDraft()).success,true);
});

test('public projection hides private/unreviewed approval documents and exposes only reviewed public-safe documents',()=>{
 const a=isolated();
 const {publicProject}=a.load('@/lib/server/services/public-projects');
 const raw=baseDraft({
  status:'published',
  publicApproved:true,
  media:[
   {url:`/api/media/${uuid(1)}`,kind:'cover',configurationId:'',phaseId:'',brochureReviewed:false},
   {url:`/api/media/${uuid(2)}`,kind:'floor_plan',configurationId:'u1',phaseId:'',brochureReviewed:false,title:'East Facing',exactCarpetArea:780,fileType:'image'},
   {url:`/api/media/${uuid(3)}#file.pdf`,kind:'fire_noc',configurationId:'',phaseId:'p1',brochureReviewed:false,title:'Private Fire NOC',documentReviewed:false,publicApproved:false,fileType:'pdf'},
   {url:`/api/media/${uuid(4)}#file.pdf`,kind:'rera_certificate',configurationId:'',phaseId:'p1',brochureReviewed:false,title:'Public RERA Cert',issuingAuthority:'MahaRERA',referenceNumber:'P52100001234',documentReviewed:true,publicApproved:true,fileType:'pdf'},
   {url:`/api/media/${uuid(5)}`,kind:'architectural_elevation',configurationId:'',phaseId:'p1',brochureReviewed:false,title:'Front Elevation',fileType:'image'},
  ],
 });
 const projected=publicProject('proj-1',raw);
 assert.ok(projected);
 assert.equal(projected.media.some(m=>m.kind==='fire_noc'),false);
 assert.equal(projected.media.some(m=>m.kind==='rera_certificate'),true);
 assert.equal(projected.media.some(m=>m.kind==='architectural_elevation'),true);

 // Contact detail leak inside document title blocks public projection
 const leaky=baseDraft({
  status:'published',
  publicApproved:true,
  media:[
   {url:`/api/media/${uuid(1)}`,kind:'cover',configurationId:'',phaseId:'',brochureReviewed:false},
   {url:`/api/media/${uuid(4)}#file.pdf`,kind:'rera_certificate',configurationId:'',phaseId:'p1',brochureReviewed:false,title:'Call 9876543210',documentReviewed:true,publicApproved:true,fileType:'pdf'},
  ],
 });
 assert.equal(publicProject('proj-2',leaky),null);
});

test('uploadProjectMedia rejects unauthorized users, SVG/HTML uploads, and oversized images',async()=>{
 const a=isolated({
  users,
  new_projects:{'proj-1':{...baseDraft(),status:'draft',version:1}},
 },{modules:{'pdf-lib':require('pdf-lib')}});
 const {POST}=route(a,'admin/projects/[id]/media');
 const makeForm=file=>{const fd=new FormData();fd.set('file',file);return fd;};
 // Unauthorized (no token) & non-admin (403)
 assert.equal((await POST(request('/admin/projects/proj-1/media','','POST',makeForm(new File([Buffer.from('x')],'a.png',{type:'image/png'}))),context('proj-1'))).status,401);
 assert.equal((await POST(request('/admin/projects/proj-1/media','owner','POST',makeForm(new File([Buffer.from('x')],'a.png',{type:'image/png'}))),context('proj-1'))).status,403);
 // SVG rejected
 assert.equal((await POST(request('/admin/projects/proj-1/media','admin','POST',makeForm(new File([Buffer.from('<svg></svg>')],'a.svg',{type:'image/svg+xml'}))),context('proj-1'))).status,400);
 // HTML rejected
 assert.equal((await POST(request('/admin/projects/proj-1/media','admin','POST',makeForm(new File([Buffer.from('<html></html>')],'a.html',{type:'text/html'}))),context('proj-1'))).status,400);
 // Image > 10 MB rejected
 const bigImg=new File([new Uint8Array(10*1024*1024+10)],'big.png',{type:'image/png'});
 assert.equal((await POST(request('/admin/projects/proj-1/media','admin','POST',makeForm(bigImg)),context('proj-1'))).status,413);
 // Invalid PDF content rejected
 assert.equal((await POST(request('/admin/projects/proj-1/media','admin','POST',makeForm(new File([Buffer.from('not a pdf')],'fake.pdf',{type:'application/pdf'}))),context('proj-1'))).status,400);
});

test('reorderProjectMedia and replaceProjectMediaItem preserve unrelated media and stable unit IDs',()=>{
 const {replaceProjectMediaItem,reorderProjectMedia}=isolated().load('@/lib/project-editor-state');
 const draft=baseDraft({media:[
  {url:`/api/media/${uuid(1)}`,kind:'cover',configurationId:'',phaseId:'',brochureReviewed:false},
  {url:`/api/media/${uuid(2)}`,kind:'floor_plan',configurationId:'u1',phaseId:'',brochureReviewed:false,title:'Plan A'},
  {url:`/api/media/${uuid(3)}`,kind:'floor_plan',configurationId:'u1',phaseId:'',brochureReviewed:false,title:'Plan B'},
 ]});
 const reordered=reorderProjectMedia(draft,`/api/media/${uuid(3)}`, -1, m=>m.kind==='floor_plan'&&m.configurationId==='u1');
 assert.deepEqual(Array.from(reordered.media.map(m=>m.url)),[`/api/media/${uuid(1)}`,`/api/media/${uuid(3)}`,`/api/media/${uuid(2)}`]);
 const replaced=replaceProjectMediaItem(reordered,`/api/media/${uuid(2)}`,{url:`/api/media/${uuid(9)}`,kind:'floor_plan',configurationId:'u1',phaseId:'',brochureReviewed:false,title:'Plan A v2'});
 assert.equal(replaced.media[2].url,`/api/media/${uuid(9)}`);
 assert.equal(replaced.media[2].configurationId,'u1');
});

test('Public ProjectShowcase renders Floor Plans filter, Architecture, Approvals disclaimer, and hides empty sections',()=>{
 const emptyHtml=loadShowcase(baseDraft());
 assert.doesNotMatch(emptyHtml,/Floor Plans &amp; Layouts|Master Plan &amp; Architecture|Approvals &amp; Documents|Project brochure/);

 const fullHtml=loadShowcase(baseDraft({media:[
  {url:`/api/projects/p/media/${uuid(1)}`,kind:'cover',configurationId:'',phaseId:'',brochureReviewed:false},
  {url:`/api/projects/p/media/${uuid(2)}`,kind:'floor_plan',configurationId:'u1',phaseId:'',brochureReviewed:false,title:'Type A',exactCarpetArea:780,fileType:'image'},
  {url:`/api/projects/p/media/${uuid(3)}`,kind:'floor_plan',configurationId:'u2',phaseId:'',brochureReviewed:false,title:'Type C',exactCarpetArea:1150,fileType:'pdf'},
  {url:`/api/projects/p/media/${uuid(4)}`,kind:'master_layout_plan',configurationId:'',phaseId:'p1',brochureReviewed:false,title:'Master Plan',fileType:'image'},
  {url:`/api/projects/p/media/${uuid(5)}`,kind:'rera_certificate',configurationId:'',phaseId:'p1',brochureReviewed:false,title:'MahaRERA Certificate',issuingAuthority:'MahaRERA',referenceNumber:'P52100001234',documentReviewed:true,publicApproved:true,fileType:'pdf'},
  {url:`/api/projects/p/media/${uuid(6)}`,kind:'title_legal_document',configurationId:'',phaseId:'p1',brochureReviewed:false,title:'Secret Legal Doc',documentReviewed:false,publicApproved:false,fileType:'pdf'},
 ]}));
 assert.match(fullHtml,/Floor Plans &amp; Layouts/);
 assert.match(fullHtml,/Filter floor plans by configuration/);
 assert.match(fullHtml,/780 sq\. ft\./);
 assert.match(fullHtml,/Open PDF floor plan/);
 assert.match(fullHtml,/Master Plan &amp; Architecture/);
 assert.match(fullHtml,/Approvals &amp; Documents/);
 assert.match(fullHtml,/MahaRERA Certificate/);
 assert.match(fullHtml,/Builder-provided documents are not independently verified by PropBank/);
 assert.doesNotMatch(fullHtml,/Secret Legal Doc/);
});
