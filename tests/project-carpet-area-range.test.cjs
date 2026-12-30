const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {isolated,users,request,route,context}=require('./fixtures/native-server.cjs');

const draft=()=>({name:'Area Range Project',developerName:'Example Developer',category:'residential',categories:['residential'],constructionStatus:'planned',description:'',location:{state:'Maharashtra',city:'Pune',locality:'Central',address:'',pincode:'',mapUrl:''},phases:[{id:'phase',name:'Phase 1',registrationType:'registered',registrationNumber:'REG-1',exemptionReason:'',constructionStatus:'planned',possessionDate:'2028-01-01',towers:1,floors:10,units:20}],configurations:[{id:'home',category:'residential',unitType:'2 BHK',startingCarpetArea:650.25,endingCarpetArea:850.75,minimumPrice:5000000,maximumPrice:6000000,availability:'available',phaseId:'phase'}],amenities:[],media:[]});

test('Admin create and edit persist both decimal carpet areas without changing other unit fields',async()=>{
 const app=isolated({users}),create=route(app,'admin/projects'),value=draft();
 const created=await create.POST(request('/admin/projects','admin','POST',{project:value}));assert.equal(created.status,201,await created.clone().text());
 const {id}=await created.json(),saved=app.state.new_projects[id].configurations[0];assert.equal(saved.startingCarpetArea,650.25);assert.equal(saved.endingCarpetArea,850.75);assert.equal(saved.unitType,'2 BHK');
 const update=route(app,'admin/projects/[id]'),next=draft();next.configurations[0].endingCarpetArea=925.5;
 const edited=await update.PUT(request('/admin/projects/'+id,'admin','PUT',{version:1,project:next}),context(id));assert.equal(edited.status,200,await edited.clone().text());
 assert.equal(app.state.new_projects[id].configurations[0].startingCarpetArea,650.25);assert.equal(app.state.new_projects[id].configurations[0].endingCarpetArea,925.5);
 const read=await update.GET(request('/admin/projects/'+id,'admin'),context(id));assert.equal(read.status,200);assert.match(await read.text(),/"endingCarpetArea":925.5/);
});

test('range validation identifies both required values and rejects a reversed range',()=>{
 const app=isolated(),domain=app.load('@/lib/new-project-domain'),form=app.load('@/lib/project-form-validation'),value=draft();
 assert.equal(domain.projectDraftSchema.safeParse(value).success,true);
 value.configurations[0].startingCarpetArea=0;value.configurations[0].endingCarpetArea=0;
 assert.equal(form.projectFormIssues(value,3).filter(issue=>issue.path.includes('CarpetArea')).map(issue=>issue.path).join(','),'configurations.0.startingCarpetArea,configurations.0.endingCarpetArea');
 value.configurations[0].startingCarpetArea=900;value.configurations[0].endingCarpetArea=650;
 assert.equal(domain.projectDraftSchema.safeParse(value).success,false);
 assert.ok(form.projectFormIssues(value,3).some(issue=>issue.path==='configurations.0.endingCarpetArea'));
});

test('Admin API rejects an inverted carpet range before Firestore persistence',async()=>{
 const app=isolated({users}),value=draft();value.configurations[0].endingCarpetArea=600;
 const response=await route(app,'admin/projects').POST(request('/admin/projects','admin','POST',{project:value}));
 assert.equal(response.status,400);assert.equal(Object.keys(app.state.new_projects||{}).length,0);
});

test('published range and legacy single-area records display their exact saved values and filter by area',()=>{
 const app=isolated(),domain=app.load('@/lib/new-project-domain'),publicProjects=app.load('@/lib/server/services/public-projects'),value=draft();
 const published=publicProjects.publicProject('new',{...value,status:'published',publicApproved:true});assert.ok(published);
 assert.equal(domain.projectCarpetAreaText(published.configurations[0]),'650.25 – 850.75 sq. ft.');
 assert.equal(publicProjects.matchingProjectConfigurations(published,new URLSearchParams('minArea=800&maxArea=900')).length,1);
 assert.equal(publicProjects.matchingProjectConfigurations(published,new URLSearchParams('minArea=900')).length,0);
 value.configurations[0].endingCarpetArea=650.25;
 assert.equal(domain.projectCarpetAreaText(value.configurations[0]),'650.25 sq. ft.');
 const legacy=draft();legacy.configurations[0]={id:'home',category:'residential',unitType:'2 BHK',carpetArea:700,areaUnit:'sq_ft',minimumPrice:5000000,maximumPrice:6000000,availability:'available',phaseId:'phase'};
 const old=publicProjects.publicProject('old',{...legacy,status:'published',publicApproved:true});assert.ok(old);assert.equal(domain.projectCarpetAreaText(old.configurations[0]),'700 sq. ft.');
 assert.equal(publicProjects.matchingProjectConfigurations(old,new URLSearchParams('minArea=690&maxArea=710')).length,1);
});

test('Admin Step 4 shows paired area inputs and no measurement dropdown',()=>{
 const source=fs.readFileSync('src/features/admin/AdminProjects.tsx','utf8'),css=fs.readFileSync('src/features/admin/AdminProjects.module.css','utf8');
 assert.match(source,/Starting Carpet Area \(sq\. ft\.\) \*/);assert.match(source,/Ending Carpet Area \(sq\. ft\.\) \*/);
 assert.doesNotMatch(source,/Area measurement<select/);assert.match(css,/\.areaRange\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/@media\(max-width:600px\)\{\.areaRange\{grid-template-columns:1fr/);
});
