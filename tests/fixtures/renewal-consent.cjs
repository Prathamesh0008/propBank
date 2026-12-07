const assert=require('node:assert/strict');
const {request,route}=require('./native-server.cjs');
// Financial/inventory regression fixtures start after real mocked counterpart consent.
// Older fixtures lack a canonical document; materialize their synthetic embedded tenancy only.
async function beginRenewal(app,uid='owner',id='P'){
 const p=app.state.properties[id],t=p.tenants?.filter(t=>t.isActive===true)[0];
 if(t&&!app.state.tenants?.[t.id]){app.state.tenants||={};app.state.tenants[t.id]={...t,id:t.id,propertyId:id,ownerUID:p.ownerUID,linkConfirmationRequired:false};}
 const initiator=uid==='admin'?p.ownerUID:uid,endpoint=route(app,'agreements/request-renewal');
 let r=await endpoint.POST(request('/agreements/request-renewal',initiator,'POST',{propertyId:id,action:'request-consent'}));assert.equal(r.status,200,await r.clone().text());
 const current=app.state.properties[id].agreementRequest;
 if(current.consentStatus==='pending'){r=await endpoint.POST(request('/agreements/request-renewal',current.counterpartUID,'POST',{propertyId:id,action:'accept-consent',requestId:current.id}));assert.equal(r.status,200,await r.clone().text());}
 return app.state.properties[id].agreementRequest.id;
}
async function renewalRequest(app,req){
 const body=await req.clone().json(),p=app.state.properties[body.propertyId],uid=(req.headers.get('Authorization')||'').replace(/^Bearer /,'');
 if((body.action||'request')!=='request'||!p||![p.ownerUID,'admin',...(p.tenants||[]).map(t=>t.userUID)].includes(uid))return req;
 if((p.tenants||[]).filter(t=>t.isActive===true).length!==1||new URL(req.url).pathname.endsWith('/renew')&&uid!==p.ownerUID&&uid!=='admin')return req;
 const current=p.agreementRequest;
 if(current?.kind==='termination'&&current.status==='pending')return req;
 if(!current||current.status!=='pending'||current.consentStatus!=='accepted')await beginRenewal(app,uid,body.propertyId);
 const next={...body,requestId:app.state.properties[body.propertyId].agreementRequest.id};
 return new Request(req,{body:JSON.stringify(next)});
}
module.exports={beginRenewal,renewalRequest};
