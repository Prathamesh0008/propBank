const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),React=require('react');
const {isolated}=require('./fixtures/native-server.cjs');
const lib=()=>{const output={};const code=ts.transpileModule(fs.readFileSync('src/features/search/discovery-filters.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText;new Function('exports','require',code)(output,name=>name.startsWith('@/lib/')?isolated().load(name):require(name));return output;};
test('URL filters normalize supported values and round-trip all applied filters',()=>{const l=lib(),f=l.readDiscoveryFilters(new URLSearchParams('type=rent&q=Pune&categories=Residential,commercial,invalid&types=rent,rent&projectCondition=New+Project&minPrice=10000&maxPrice=50000&sort=price-high'));assert.deepEqual(f.categories,['residential','commercial']);assert.deepEqual(f.kinds,['rent']);assert.deepEqual(l.readDiscoveryFilters(l.discoveryParams(f)),f);assert.equal(l.readDiscoveryFilters(new URLSearchParams('type=admin&maxPrice=NaN&minPrice=-1')).max,0)});
test('category and budget use canonical prices and exclude unknown amounts without treating them as zero',()=>{const l=lib(),rows=[{id:'a',listingType:'rent',propertyType:'residential',expectedRent:25000,price:25000},{id:'b',listingType:'rent',propertyType:'commercial',expectedRent:15000,price:15000},{id:'c',listingType:'rent',propertyType:'residential'},{id:'d',listingType:'rent',propertyType:'residential',expectedRent:45000,price:45000}],f=l.readDiscoveryFilters(new URLSearchParams('type=rent&categories=residential&minPrice=20000&maxPrice=30000'));assert.deepEqual(l.filterDiscoveryProperties(rows,f).map(p=>p.id),['a']);assert.deepEqual(l.sortDiscoveryProperties(rows,'price-low').map(p=>p.id),['b','a','d','c']);assert.deepEqual(l.sortDiscoveryProperties(rows,'price-high').map(p=>p.id),['d','a','b','c'])});
function setup(initialURL='type=rent'){let params=new URLSearchParams(initialURL),cursor=0,values=[],effects=[],tree,calls=[],fail=false;const refs=[],deps=[],memos=[];let refCursor=0,effectCursor=0,memoCursor=0,sortCalls=0;const l=lib(),sort=l.sortDiscoveryProperties;l.sortDiscoveryProperties=(...args)=>{sortCalls++;return sort(...args)};const hooks={...React,useMemo:(fn,next)=>{const i=memoCursor++;if(!memos[i]||next.some((v,j)=>!Object.is(v,memos[i].deps[j])))memos[i]={value:fn(),deps:next};return memos[i].value},useState:initial=>{const i=cursor++;if(!(i in values))values[i]=initial;return[values[i],v=>values[i]=typeof v==='function'?v(values[i]):v]},useRef:initial=>{const i=refCursor++;return refs[i]||(refs[i]={current:initial})},useEffect:(fn,next)=>{const i=effectCursor++;if(!deps[i]||next.some((v,j)=>v!==deps[i][j])){deps[i]=next;effects.push(fn)}}};const rows=[{id:'A',title:'Synthetic Home',listingType:'rent',propertyType:'residential',configuration:'2 BHK',expectedRent:20000,images:[]},{id:'B',title:'Synthetic Office',listingType:'rent',propertyType:'commercial',structure:'Office',expectedRent:35000,images:[]}];
const service={searchPropertyPage:async(q,type,condition,token,categories=[],bhk='',structure='')=>{calls.push({q,type,condition,token,categories,bhk,structure});if(fail)throw fail instanceof Error?fail:Error('fixture failure');return {properties:(type==='buy'?[]:token?[rows[0],{...rows[0],id:'C',title:'Synthetic Third'}]:rows).filter(p=>!categories.length||categories.includes(p.propertyType)),nextCursor:type==='rent'&&!token?'next':null}}};
const out={},source=ts.transpileModule(fs.readFileSync('src/features/search/SearchResults.tsx','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
const multiSelectComponent=(()=>{const mod={};const code=ts.transpileModule(fs.readFileSync('src/components/MultiSelectDropdown.tsx','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;new Function('exports','require',code)(mod,name=>name.endsWith('.css')?{__esModule:true,default:new Proxy({},{get:(_,k)=>String(k)})}:require(name));return mod;})();
new Function('exports','require',source)(out,name=>name==='@/components/MultiSelectDropdown'?multiSelectComponent:(name==='@/lib/property-search-price'||name==='@/lib/property-category'||name==='@/lib/property-bhk')?require('./fixtures/native-server.cjs').isolated().load(name):name==='react'?hooks:name==='./discovery-filters'?l:name==='@/lib/property-presentation'?{propertyPricing:p=>({amount:p.expectedRent??null,monthly:true})}:name==='@/lib/property-address'?{formatPropertyAddress:()=> 'Pune'}:name==='@/lib/property-purpose'?{purposeLabel:()=> 'For Rent'}:name==='@/features/properties/PropertyPurposeSummary'?{__esModule:true,default:()=>null}:name==='@/lib/api-client'?{apiFetch:async()=>{throw Error('No mutations')}}:name==='@tanstack/react-query'?{useQueryClient:()=>({fetchQuery:o=>o.queryFn()})}:name==='@/lib/navigation'?{useSearchParams:()=>[params,p=>{params=p}],useNavigate:()=>()=>{},Link:'a'}:name==='@/services/propertyService'?{propertyService:service}:name==='@/hooks/use-toast'?{useToast:()=>({toast:()=>{}})}:name==='../../firebase'?{auth:{currentUser:null}}:name==='../../utils/config'?{API_BASE_URL:'/api'}:name==='@/lib/data-refresh'?{useDataRefresh:()=>{}}:name.endsWith('.css')?{__esModule:true,default:new Proxy({},{get:(_,k)=>String(k)})}:require(name));
const nodes=(n,p)=>{if(!n||typeof n!=='object')return[];const expanded=typeof n.type==='function'?n.type(n.props):n;return[...(p(n)?[n]:[]),...(expanded!==n?nodes(expanded,p):React.Children.toArray(n.props?.children).flatMap(c=>nodes(c,p)))];};const text=n=>{if(typeof n==='string'||typeof n==='number')return String(n);if(!n||typeof n!=='object')return'';const expanded=typeof n.type==='function'?n.type(n.props):n;return expanded!==n?text(expanded):React.Children.toArray(n.props?.children).map(text).join('');};
const render=()=>{cursor=refCursor=effectCursor=memoCursor=0;tree=out.default();const work=effects;effects=[];work.forEach(fn=>fn());};const settle=async()=>{render();await new Promise(r=>setImmediate(r));render();};return {settle,render,calls,sortCalls:()=>sortCalls,text:()=>text(tree),button:label=>nodes(tree,n=>n.type==='button'&&text(n).trim()===label)[0],changeURL:url=>{params=new URLSearchParams(url)},params:()=>params,fail:value=>fail=value,find:p=>nodes(tree,p)};
}
test('bounded pagination deduplicates rows, does not rewrite URL, and survives sorting without losing pages',async()=>{const p=setup();await p.settle();assert.equal(p.calls.length,1);p.button('Load More Properties').props.onClick();await p.settle();assert.match(p.text(),/3 properties loaded/);assert.equal(p.calls[1].token,'next');const sort=p.find(n=>n.type==='select'&&n.props.value==='recommended')[0];sort.props.onChange({target:{value:'price-high'}});await p.settle();assert.equal(p.calls.length,2);assert.match(p.text(),/3 properties loaded/);assert.equal(p.params().get('sort'),'price-high')});
test('URL back/forward changes restore transaction and filters; clearing cannot retain stale parameters',async()=>{const p=setup();await p.settle();p.changeURL('type=buy&q=Mumbai&categories=commercial&maxPrice=50000');await p.settle();assert.equal(p.calls.at(-1).type,'buy');assert.match(p.text(),/No matching properties/);p.button('Clear search and filters').props.onClick();await p.settle();assert.equal(p.params().toString(),'type=buy');p.changeURL('type=rent');await p.settle();assert.match(p.text(),/Synthetic Home/)});
test('failed requests render retry instead of a misleading empty state and can recover',async()=>{const p=setup();p.fail(true);await p.settle();assert.match(p.text(),/could not be loaded/);assert.doesNotMatch(p.text(),/No matching properties/);p.fail(false);p.button('Retry search').props.onClick();await p.settle();assert.match(p.text(),/Synthetic Home/)});
test('page opts out of demo tooling, avoids stock photograph fallbacks and preserves existing enquiry endpoint',()=>{const s=fs.readFileSync('src/features/search/SearchResults.tsx','utf8');assert.match(s,/data-demo-autofill="off"/);assert.doesNotMatch(s,/images.unsplash.com/);assert.match(s,/admin\/notifications/);assert.match(s,/enquiryInFlight.current/);assert.match(s,/formatPropertyAddress\(property\)/);assert.match(s,/\/property\/\$\{property.id\}/)});


test('Buy/Rent tabs override conflicting advanced purposes and clear incomparable budgets',async()=>{const p=setup();p.changeURL('type=rent&types=buy&minPrice=20000&maxPrice=50000');await p.settle();p.button('Buy').props.onClick();await p.settle();assert.equal(p.params().toString(),'type=buy');assert.equal(p.calls.at(-1).type,'buy');});
test('failed continuation preserves loaded rows and retries the same cursor',async()=>{const p=setup();await p.settle();p.fail(true);p.button('Load More Properties').props.onClick();await p.settle();assert.match(p.text(),/Synthetic Home/);assert.match(p.text(),/Retry loading more/);p.fail(false);p.button('Retry loading more').props.onClick();await p.settle();assert.match(p.text(),/3 properties loaded/);assert.equal(p.calls.at(-1).token,'next');});
test('unsubmitted category edits do not change continuation filters or its URL',async()=>{const p=setup();await p.settle();p.find(n=>n.type==='select'&&n.props['aria-label']==='Property category')[0].props.onChange({target:{value:'commercial'}});await p.settle();assert.equal(p.calls.length,1);p.button('Load More Properties').props.onClick();await p.settle();assert.match(p.text(),/3 properties loaded/);assert.equal(p.params().toString(),'type=rent');});
test('category URL initializes the selected filter and reaches the server on every continuation',async()=>{const p=setup('type=rent&categories=residential');await p.settle();assert.deepEqual(p.calls[0].categories,['residential']);assert.equal(p.find(n=>n.type==='select'&&n.props['aria-label']==='Property category')[0].props.value,'residential');assert.match(p.text(),/Synthetic Home/);assert.doesNotMatch(p.text(),/Synthetic Office/);p.button('Load More Properties').props.onClick();await p.settle();assert.deepEqual(p.calls[1].categories,['residential']);assert.equal(p.calls[1].token,'next');assert.match(p.text(),/Synthetic Third/);assert.equal(p.params().get('categories'),'residential');});
test('category change, browser URL restoration and clearing restart pagination without stale category state',async()=>{const p=setup('type=rent&categories=residential');await p.settle();p.changeURL('type=rent&categories=commercial');await p.settle();assert.deepEqual(p.calls.at(-1).categories,['commercial']);assert.equal(p.calls.at(-1).token,'');assert.match(p.text(),/Synthetic Office/);assert.doesNotMatch(p.text(),/Synthetic Home/);p.changeURL('type=rent&categories=residential');await p.settle();assert.deepEqual(p.calls.at(-1).categories,['residential']);assert.match(p.text(),/Synthetic Home/);p.changeURL('type=buy&categories=industrial&types=buy,rent');await p.settle();assert.match(p.text(),/No matches in the scanned pages yet/);p.button('Load More Properties').props.onClick();await p.settle();assert.match(p.text(),/No matching properties yet/);p.button('Clear search and filters').props.onClick();await p.settle();assert.equal(p.params().toString(),'type=buy');assert.deepEqual(p.calls.at(-1).categories,[]);});
test('new URL category starts with loading rather than stale cards while its server request is pending',async()=>{const p=setup('type=rent&categories=residential');await p.settle();p.changeURL('type=rent&categories=commercial');const pending=p.settle();p.render();assert.doesNotMatch(p.text(),/Synthetic Home/);await pending;assert.match(p.text(),/Synthetic Office/);});

test('canonical category resolution honors explicit legacy categories without substring matches',()=>{const l=lib(),f=l.readDiscoveryFilters(new URLSearchParams('categories=commercial'));assert.deepEqual(l.filterDiscoveryProperties([{id:'legacy',propertyType:'Office',propertyCategory:'commercial'},{id:'invalid',propertyType:'commercialish'},{id:'home',propertyType:'residential'}],f).map(row=>row.id),['legacy']);});

test('unrelated renders reuse sorted records while data and sort changes recompute',async()=>{const p=setup();await p.settle();const before=p.sortCalls(),requests=p.calls.length;p.render();p.render();assert.equal(p.sortCalls()-before,0);assert.equal(p.calls.length,requests);p.button('Load More Properties').props.onClick();await p.settle();assert.ok(p.sortCalls()>before);const loaded=p.sortCalls();p.find(n=>n.type==='select'&&n.props.value==='recommended')[0].props.onChange({target:{value:'price-high'}});await p.settle();assert.ok(p.sortCalls()>loaded);assert.equal(p.calls.length,requests+1);});
test('starting and ending price filters preserve independent URL values',async()=>{const h=setup('type=rent&maxPrice=50000');await h.settle();assert.equal(h.params().get('maxPrice'),'50000');const select=h.find(n=>n.type==='select'&&n.props.id==='discovery-price-min')[0];select.props.onChange({target:{value:'20000'}});h.render();h.find(n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});await h.settle();assert.equal(h.params().get('minPrice'),'20000');assert.equal(h.params().get('maxPrice'),'50000');const max=h.find(n=>n.type==='select'&&n.props.id==='discovery-price-max')[0];assert.ok(max);max.props.onChange({target:{value:''}});h.render();h.find(n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});await h.settle();assert.equal(h.params().get('minPrice'),'20000');assert.equal(h.params().has('maxPrice'),false);});
test('commercial structure filters survive URL round-trip', () => {
  const l = lib();

  const filters = l.readDiscoveryFilters(
    new URLSearchParams(
      'type=rent&categories=commercial&structure=Office'
    )
  );

  assert.equal(filters.structure, 'Office');

  assert.equal(
    l.discoveryParams(filters).get('structure'),
    'Office'
  );

  assert.deepEqual(
    l.readDiscoveryFilters(l.discoveryParams(filters)),
    filters
  );
});

test('commercial structure filtering excludes other structures', () => {
  const l = lib();

  const rows = [
    { id: 'office', propertyType: 'commercial', structure: 'Office' },
    { id: 'shop', propertyType: 'commercial', structure: 'Shop' },
    { id: 'shed', propertyType: 'industrial', structure: 'Shed' }
  ];

  const filters = l.readDiscoveryFilters(
    new URLSearchParams('categories=commercial&structure=Office')
  );

  assert.deepEqual(
    l.filterDiscoveryProperties(rows, filters).map(p => p.id),
    ['office']
  );
});

test('industrial structure filtering supports all canonical structures', () => {
  const l = lib();

  const rows = ['Unit', 'RCC', 'Shed', 'Land'].map(structure => ({
    id: structure,
    propertyType: 'industrial',
    structure
  }));

  for (const structure of ['Unit', 'RCC', 'Shed', 'Land']) {
    const filters = l.readDiscoveryFilters(
      new URLSearchParams(
        `categories=industrial&structure=${structure}`
      )
    );

    assert.deepEqual(
      l.filterDiscoveryProperties(rows, filters).map(p => p.id),
      [structure]
    );
  }
});

test('invalid or incompatible structures are cleared', () => {
  const l = lib();

  for (const query of [
    'categories=residential&structure=Office',
    'categories=commercial&structure=Shed',
    'categories=industrial&structure=Office',
    'categories=commercial,industrial&structure=Office'
  ]) {
    const filters = l.readDiscoveryFilters(
      new URLSearchParams(query)
    );

    assert.equal(filters.structure, '');
    assert.equal(l.discoveryParams(filters).has('structure'), false);
  }
});

test('All Properties shows category-specific BHK and Structure multi-select dropdowns, sends them on each page, and clears stale selections',async()=>{
 const p=setup('type=rent&categories=residential');await p.settle();
 let trigger=p.find(n=>n.type==='button'&&n.props['aria-label']==='BHK')[0];
 assert.ok(trigger);assert.equal(trigger.props['aria-expanded'],false);
 assert.equal(p.find(n=>n.type==='button'&&n.props['aria-label']==='Property structure').length,0);
 trigger.props.onClick();p.render();
 assert.equal(p.find(n=>n.type==='button'&&n.props['aria-label']==='BHK')[0].props['aria-expanded'],true);
 let boxes=p.find(n=>n.type==='input'&&n.props.type==='checkbox');
 assert.equal(boxes.length,5);
 // Select 1 BHK and 2 BHK while keeping dropdown open
 boxes[0].props.onChange({target:{checked:true}});p.render();
 assert.equal(p.find(n=>n.type==='button'&&n.props['aria-label']==='BHK')[0].props['aria-expanded'],true);
 boxes=p.find(n=>n.type==='input'&&n.props.type==='checkbox');
 boxes[1].props.onChange({target:{checked:true}});p.render();
 assert.match(p.text(),/1 BHK, 2 BHK/);
 // Select All & Clear inside dropdown
 p.button('Select All').props.onClick();p.render();
 assert.match(p.text(),/5 BHK selected/);
 p.button('Clear').props.onClick();p.render();
 assert.match(p.text(),/Any BHK/);
 // Select 1 BHK + 2 BHK and submit
 boxes=p.find(n=>n.type==='input'&&n.props.type==='checkbox');
 boxes[0].props.onChange({target:{checked:true}});p.render();
 boxes=p.find(n=>n.type==='input'&&n.props.type==='checkbox');
 boxes[1].props.onChange({target:{checked:true}});p.render();
 p.find(n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});await p.settle();
 assert.equal(p.params().get('bhk'),'1,2');assert.equal(p.calls.at(-1).bhk,'1,2');
 p.button('Load More Properties').props.onClick();await p.settle();assert.equal(p.calls.at(-1).bhk,'1,2');assert.equal(p.calls.at(-1).token,'next');
 // Switch to commercial -> clears BHK, shows Commercial Structure multi-select
 p.find(n=>n.type==='select'&&n.props['aria-label']==='Property category')[0].props.onChange({target:{value:'commercial'}});p.render();
 assert.equal(p.find(n=>n.type==='button'&&n.props['aria-label']==='BHK').length,0);
 trigger=p.find(n=>n.type==='button'&&n.props['aria-label']==='Property structure')[0];assert.ok(trigger);
 trigger.props.onClick();p.render();
 boxes=p.find(n=>n.type==='input'&&n.props.type==='checkbox');
 assert.equal(boxes.length,2);
 boxes[0].props.onChange({target:{checked:true}});p.render();
 boxes=p.find(n=>n.type==='input'&&n.props.type==='checkbox');
 boxes[1].props.onChange({target:{checked:true}});p.render();
 assert.match(p.text(),/Office, Shop/);
 p.find(n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});await p.settle();
 assert.equal(p.params().has('bhk'),false);assert.equal(p.params().get('structure'),'Office,Shop');assert.equal(p.calls.at(-1).structure,'Office,Shop');
 // Close via Escape & open advanced filters to verify no duplicate Property category
 p.find(n=>n.type==='button'&&n.props['aria-label']==='Property structure')[0].props.onClick();p.render();
 p.find(n=>typeof n.props?.onKeyDown==='function')[0].props.onKeyDown({key:'Escape',stopPropagation(){}});p.render();
 assert.equal(p.find(n=>n.type==='button'&&n.props['aria-label']==='Property structure')[0].props['aria-expanded'],false);
 p.find(n=>n.type==='button'&&n.props['aria-controls']==='search-advanced-filters')[0].props.onClick();p.render();
 assert.equal(p.find(n=>n.type==='legend'&&n.props?.children==='Property category').length,0);
 assert.equal(p.find(n=>n.type==='legend'&&n.props?.children==='Listing purpose').length,1);
 p.find(n=>n.type==='select'&&n.props['aria-label']==='Property category')[0].props.onChange({target:{value:''}});p.render();
 assert.equal(p.find(n=>n.type==='button'&&n.props['aria-label']==='BHK').length,0);
 assert.equal(p.find(n=>n.type==='button'&&n.props['aria-label']==='Property structure').length,0);
 p.find(n=>n.type==='input'&&n.props.type==='checkbox')[0].props.onChange({target:{checked:true}});p.render();
 p.button('Apply filters').props.onClick();await p.settle();
 assert.equal(p.params().get('types'),'buy');
 p.button('Clear filters').props.onClick();await p.settle();assert.equal(p.params().toString(),'type=rent');
 // Industrial URL restoration shows all 4 canonical structures
 p.changeURL('type=rent&categories=industrial&structure=Unit,Shed');await p.settle();
 assert.match(p.text(),/Unit, Shed/);
 p.find(n=>n.type==='button'&&n.props['aria-label']==='Property structure')[0].props.onClick();p.render();
 assert.equal(p.find(n=>n.type==='div'&&n.props?.id==='discovery-structure-options')[0].props.children[1].props.children.length,4);
});

test('All Properties reports the confirmed database quota response without treating it as an empty result',async()=>{
 const source=ts.transpileModule(fs.readFileSync('src/services/propertyService.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText;
 const output={};new Function('exports','require',source)(output,name=>name==='@/lib/api-client'?{apiFetch:async()=>Response.json({success:false,code:'FIRESTORE_RESOURCE_EXHAUSTED',message:'The database has reached a temporary service limit.'},{status:503})}:name==='../utils/config'?{API_BASE_URL:'/api'}:require(name));
 await assert.rejects(()=>output.propertyService.searchPropertyPage(''),error=>error.publicMessage===true&&/database reached a service limit/.test(error.message));
 const p=setup();p.fail(Object.assign(new Error('Property search is temporarily unavailable because the database reached a service limit.'),{publicMessage:true}));await p.settle();
 assert.match(p.text(),/database reached a service limit/);assert.doesNotMatch(p.text(),/No matching properties yet/);
});
