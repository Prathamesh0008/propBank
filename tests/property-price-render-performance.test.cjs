const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),{performance}=require('node:perf_hooks');

function compile(source,entry,dependencies){
 let constructors=0;
 const trackedIntl={NumberFormat:function(...args){constructors++;return new Intl.NumberFormat(...args)}};
 const code=ts.transpile(`${source}\nreturn ${entry};`,{target:ts.ScriptTarget.ES2022});
 const render=new Function(...Object.keys(dependencies),'Intl',code)(...Object.values(dependencies),trackedIntl);
 return {render,constructors:()=>constructors};
}

test('Manage Property reuses its INR formatter for agreed rent and sale prices',t=>{
 const source=fs.readFileSync('src/features/properties/ManageProperty.tsx','utf8');
 const formatter=source.match(/^const rentFormatter=.*;$/m)?.[0];
 const card=source.match(/^  const formatCardRent=.*;$/m)?.[0];
 const owner=source.match(/^  const formatOwnerPrice=.*;$/m)?.[0];
 assert.ok(formatter&&card&&owner,'card formatting functions must be present');
 const {render,constructors}=compile(`${formatter}\n${card}\n${owner}`,'{formatCardRent,formatOwnerPrice}',{memberPropertyRent:p=>p.rent,propertyPricing:p=>p.pricing});
 assert.equal(render.formatCardRent({rent:{amount:12344.98,label:'Agreed monthly rent'}}),'Agreed monthly rent: ₹12,344.98');
 assert.equal(render.formatCardRent({rent:null}),null);
 assert.equal(render.formatOwnerPrice({listingType:'rent',rent:{amount:28000,label:'Current contractual monthly rent'}}),'Current contractual monthly rent: ₹28,000');
 assert.equal(render.formatOwnerPrice({listingType:'sell',pricing:{amount:8500000,label:'Selling price'}}),'Selling price: ₹85,00,000');
 const times=[];for(let sample=0;sample<3;sample++){const start=performance.now();for(let i=0;i<500;i++)render.formatCardRent({rent:{amount:i*7919,label:'Agreed monthly rent'}});times.push(performance.now()-start)}
 t.diagnostic(JSON.stringify({formatterConstructions:constructors(),median500FormattingMs:times.sort((a,b)=>a-b)[1]}));assert.equal(constructors(),1);
});

test('Search Results reuses its INR formatter and preserves asking-price output',t=>{
 const source=fs.readFileSync('src/features/search/SearchResults.tsx','utf8');
 const formatter=source.slice(source.indexOf('const priceFormatter ='),source.indexOf('const SearchResults ='));
 const start=source.indexOf('  const formatPrice =');const expression=source.slice(start,source.indexOf('\n  return (',start));
 assert.match(formatter,/new Intl\.NumberFormat/);assert.match(expression,/propertyPricing\(property\)/);
 const {render,constructors}=compile(`${formatter}\n${expression}`,'formatPrice',{propertyPricing:p=>p.pricing});
 assert.equal(render({pricing:{amount:32000,monthly:true}}),'₹32,000 / month');
 assert.equal(render({pricing:{amount:8500000,monthly:false}}),'₹85,00,000');
 assert.equal(render({pricing:{amount:null,monthly:true}}),'Price not recorded');
 const times=[];for(let sample=0;sample<3;sample++){const start=performance.now();for(let i=0;i<500;i++)render({pricing:{amount:i*7919,monthly:true}});times.push(performance.now()-start)}
 t.diagnostic(JSON.stringify({formatterConstructions:constructors(),median500FormattingMs:times.sort((a,b)=>a-b)[1]}));assert.equal(constructors(),1);
});
