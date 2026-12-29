const {test}=require('node:test');
const assert=require('node:assert/strict');
const {isolated}=require('./fixtures/native-server.cjs');

test('truncated discovery continues through permitted pages and only completed scans cool down',async()=>{
 let calls=0;
 const app=isolated({}, {modules:{'@/lib/api-client':{apiFetch:async()=>Response.json({verified:true,discovered:1,truncated:++calls<3})}}});
 const {runRelationshipDiscovery}=app.load('@/lib/relationship-discovery');
 const first=await runRelationshipDiscovery('owner:test',{maxPages:1});assert.equal(first.truncated,true);
 const completed=await runRelationshipDiscovery('owner:test',{maxPages:5});assert.equal(completed.truncated,false);assert.equal(completed.discovered,2);assert.equal(calls,3);
 await runRelationshipDiscovery('owner:test',{maxPages:5});assert.equal(calls,3);
 await runRelationshipDiscovery('owner:test',{force:true,maxPages:5});assert.equal(calls,4);
});

test('concurrent discovery shares work but a longer caller continues a truncated scan',async()=>{
 let calls=0,release;
 const gate=new Promise(resolve=>{release=resolve;});
 const app=isolated({}, {modules:{'@/lib/api-client':{apiFetch:async()=>{calls++;await gate;return Response.json({verified:true,discovered:1,truncated:calls<3});}}}});
 const {runRelationshipDiscovery}=app.load('@/lib/relationship-discovery');
 const first=runRelationshipDiscovery('owner:concurrent',{maxPages:1});
 const second=runRelationshipDiscovery('owner:concurrent',{maxPages:5});
 release();const [short,long]=await Promise.all([first,second]);assert.equal(short.truncated,true);assert.equal(long.truncated,false);assert.equal(calls,3);
 const forced=await runRelationshipDiscovery('owner:concurrent',{force:true,maxPages:5});assert.equal(forced.truncated,false);assert.equal(calls,4);
});
