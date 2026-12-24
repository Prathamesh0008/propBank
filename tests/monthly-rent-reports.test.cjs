const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),crypto=require('node:crypto'),fs=require('node:fs');
const {isolated,users,properties,request,route}=require('./fixtures/native-server.cjs');
const at=day=>new Date(`${day}T06:00:00Z`);
function setup(today='2026-12-20'){
 const resolution=isolated().load('@/lib/rent-resolution');
 const t={...properties.P.tenants[0],id:'T',propertyId:'P',ownerUID:'owner',userUID:'tenant',isActive:true,linkConfirmationRequired:false,leaseStartDate:'2026-01-01',leaseEndDate:'2027-12-31',monthlyRent:'30000',paymentDueDate:'20'};
 const p={...properties.P,id:'P',isActive:true,status:'active',timezone:'Asia/Kolkata',moderationHistory:[{action:'submitted',actorUID:'owner'}],tenants:[t],agreementStartDate:t.leaseStartDate,agreementEndDate:t.leaseEndDate,monthlyRent:t.monthlyRent,paymentDueDate:t.paymentDueDate};
 const a=isolated({users:structuredClone(users),properties:{P:p},tenants:{T:t},relationship_links:{L:{propertyId:'P',tenantId:'T',relationship:'tenant',status:'linked',confirmedByUID:'tenant',ownerUID:'owner'}}},{modules:{[path.resolve('src/lib/rent-resolution.ts')]:{...resolution,localRentDate:(p,date)=>resolution.localRentDate(p,date||at(today))}}});
 a.env.TEST_STRICT_TRANSACTIONS='1';return a;
}
const reports=a=>Object.values(a.state['tenants/T/rent_payment_reports']||{});
async function read(a,uid='tenant',suffix=''){const r=await route(a,'rent-payments').GET(request('/rent-payments?propertyId=P'+suffix,uid));return {r,data:await r.json()};}
function state(a,month='2026-12',today='2026-12-20',report){return a.load('@/lib/monthly-rent-report').monthlyRentState(a.state.properties.P,a.state.tenants.T,month,today,1,report);}
function write(a,uid='tenant',month='2026-12',expectedVersion){const version=expectedVersion||crypto.createHash('sha256').update(state(a,month).terms||'unavailable').digest('hex');return route(a,'rent-payments').POST(request('/rent-payments',uid,'POST',{action:'report_paid',propertyId:'P',tenancyId:'T',month,expectedVersion:version}));}
for(const [day,allowed] of [['2026-12-12',false],['2026-12-13',true],['2026-12-20',true],['2026-12-27',true]])test(`monthly activation on ${day} is ${allowed}`,async()=>{const a=setup(day),{data}=await read(a,'tenant','&availability=1');assert.equal(data.current.canReport,allowed);const r=await write(a);assert.equal(r.status,allowed?200:409,await r.clone().text());assert.equal(reports(a).length,allowed?1:0);});
test('one declaration persists after refresh, disables its month and never changes the ledger',async()=>{const a=setup(),before=JSON.stringify(a.state.properties.P),r=await write(a);assert.equal(r.status,200,await r.clone().text());assert.equal(reports(a).length,1);const record=reports(a)[0];assert.equal(record.status,'reported_paid');assert.equal(record.tenantUID,'tenant');assert.equal(record.actorUID,'tenant');assert.equal(record.amountPaise,3000000);assert.ok(record.terms);assert.ok(record.reportedAt);assert.equal(JSON.stringify(a.state.properties.P),before);const {data}=await read(a);assert.equal(data.current.status,'reported_paid');assert.equal(data.current.canReport,false);assert.equal(data.history.find(row=>row.month==='2026-12').status,'reported_paid');});
test('repeated and concurrent clicks create one declaration and one informational Owner notice',async()=>{const a=setup(),responses=await Promise.all([write(a),write(a)]);assert.ok(responses.every(r=>r.status===200));const counts=[a.writes.length,Object.keys(a.state.admin_notifications||{}).length,Object.keys(a.state.email_deliveries||{}).length];assert.equal((await write(a)).status,200);assert.deepEqual([a.writes.length,Object.keys(a.state.admin_notifications||{}).length,Object.keys(a.state.email_deliveries||{}).length],counts);const notice=Object.values(a.state.admin_notifications).filter(n=>n.type==='rent_payment');assert.equal(notice.length,1);assert.ok(notice[0].participantUIDs.includes('owner'));assert.match(notice[0].message,/Tenant has marked the rent for 2026-12 as paid/);assert.doesNotMatch(notice[0].message,/awaiting approval|Approve Payment/);assert.equal(a.emails.length,0);});
test('Owner and Admin cannot impersonate the Tenant',async()=>{for(const uid of ['owner','admin','other']){const a=setup();assert.equal((await write(a,uid)).status,403);assert.equal(reports(a).length,0);assert.equal(a.writes.length,0);}});
test('pending, revoked, expired, transferred and ambiguous tenant relationships fail closed',async()=>{for(const mode of ['pending','revoked','expired','transferred','embedded','owner','canonical']){const a=setup();if(mode==='pending'||mode==='revoked')a.state.relationship_links.L.status=mode;if(mode==='expired')a.state.tenants.T.agreementStatus='expired';if(mode==='transferred')a.state.properties.P.ownerUID='other';if(mode==='embedded')a.state.properties.P.tenants=[];if(mode==='owner')delete a.state.properties.P.moderationHistory;if(mode==='canonical')a.state.tenants.T.status='pending';const r=await write(a);assert.ok([403,409].includes(r.status),mode);assert.equal(reports(a).length,0);assert.equal(a.writes.length,0);}});
test('invalid rent and missing due dates disable reporting',async()=>{for(const field of ['monthlyRent','paymentDueDate']){const a=setup();a.state.properties.P[field]='';a.state.tenants.T[field]='';const {data}=await read(a,'tenant','&availability=1');assert.equal(data.current.canReport,false);assert.match(data.current.reason,/review/);assert.equal((await write(a)).status,409);}});
test('future commencement and expired agreements cannot be reported',async()=>{for(const [start,end] of [['2027-01-01','2027-12-31'],['2025-01-01','2026-11-30']]){const a=setup();Object.assign(a.state.properties.P,{agreementStartDate:start,agreementEndDate:end});Object.assign(a.state.tenants.T,{leaseStartDate:start,leaseEndDate:end});assert.equal((await write(a)).status,409);assert.equal(reports(a).length,0);}});
test('cross-property and cross-tenancy request bodies are denied',async()=>{const a=setup();a.state.tenants.Q={...a.state.tenants.T,id:'Q',propertyId:'OTHER',userUID:'other'};for(const tenancyId of ['Q','missing']){const r=await route(a,'rent-payments').POST(request('/rent-payments','tenant','POST',{action:'report_paid',propertyId:'P',tenancyId,month:'2026-12',expectedVersion:'a'.repeat(64)}));assert.equal(r.status,403);}assert.equal((await read(a,'other')).r.status,403);assert.equal((await read(a,'tenant','&tenancyId=Q')).r.status,403);assert.equal(a.writes.length,0);});
test('stale confirmation after contractual or manual ledger changes is rejected',async()=>{for(const mode of ['rent','partial','settled']){const a=setup(),{data}=await read(a,'tenant','&availability=1');if(mode==='rent'){a.state.properties.P.monthlyRent='35000';a.state.tenants.T.monthlyRent='35000';}else a.state.properties.P.rentLedgersByTenancy={T:{'2026-12':{status:mode==='settled'?'paid':'partial',expectedRent:30000,amountPaid:mode==='settled'?30000:10000}}};const r=await write(a,'tenant','2026-12',data.current.version);assert.equal(r.status,409,mode);assert.equal(reports(a).length,0);}});
test('legacy approved/pending/rejected history stays unchanged and distinct',async()=>{const a=setup(),p=a.state.properties.P;p.rentLedgersByTenancy={T:{'2026-11':{status:'paid',expectedRent:30000,amountPaid:30000}}};p.rentPaymentClaims=['approved','pending','rejected'].map((status,i)=>({id:'legacy-'+i,propertyId:'P',tenancyId:'T',tenantUID:'tenant',ownerUID:'owner',month:'2026-12',amountPaise:3000000,status,reason:status==='rejected'?'Not received':''}));const before=JSON.stringify(p);assert.equal((await write(a)).status,200);assert.equal(JSON.stringify(a.state.properties.P),before);const {data}=await read(a);assert.equal(data.history.find(r=>r.month==='2026-11').status,'settled');assert.deepEqual(data.history.find(r=>r.month==='2026-12').claims.map(c=>c.status),['approved','pending','rejected']);assert.equal((await write(a,'tenant','2026-11')).status,409);});
test('partial ledger amounts remain recorded and no financial credit is manufactured',async()=>{const a=setup(),p=a.state.properties.P;p.rentLedgersByTenancy={T:{'2026-12':{status:'partial',expectedRent:30000,amountPaid:10000}}};assert.equal((await write(a)).status,200);assert.equal(p.rentLedgersByTenancy.T['2026-12'].amountPaid,10000);assert.equal(p.rentLedgersByTenancy.T['2026-12'].status,'partial');assert.equal(reports(a)[0].outstandingPaise,2000000);const row=(await read(a)).data.history.find(r=>r.month==='2026-12');assert.equal(row.recordedAmountPaid,10000);assert.equal(row.status,'reported_paid');});
test('ambiguous shared ledger records are never declared or exposed as another tenancy payment',async()=>{const a=setup();a.state.properties.P.rentLedger={'2026-12':{status:'paid',amountPaid:77777}};assert.equal((await write(a)).status,409);const {data}=await read(a);assert.equal(data.current.status,'review_required');assert.ok(!JSON.stringify(data).includes('77777'));assert.equal(data.historyNeedsReview,true);});
test('new calendar month activates independently exactly across an IST month boundary',()=>{const a=setup(),policy=a.load('@/lib/monthly-rent-report'),p=a.state.properties.P,t=a.state.tenants.T;p.paymentDueDate=t.paymentDueDate='1';assert.equal(policy.monthlyRentState(p,t,'2027-01','2026-12-24',1).canReport,false);assert.equal(policy.monthlyRentState(p,t,'2027-01','2026-12-25',1).canReport,true);assert.equal(policy.monthlyRentState(p,t,'2027-02','2026-12-25',1).canReport,false);assert.equal(policy.monthlyRentState(p,t,'2027-01','2027-01-01',1).canReport,true);const resolution=a.load('@/lib/rent-resolution');assert.equal(resolution.localRentDate(p,new Date('2026-12-24T18:29:59Z')),'2026-12-24');assert.equal(resolution.localRentDate(p,new Date('2026-12-24T18:30:00Z')),'2026-12-25');});
test('month-end leap-day uses the canonical due day, not an approximation',()=>{const a=setup(),p=a.state.properties.P,t=a.state.tenants.T;p.agreementEndDate=t.leaseEndDate='2028-12-31';p.paymentDueDate=t.paymentDueDate='31';const state=a.load('@/lib/monthly-rent-report').monthlyRentState(p,t,'2028-02','2028-02-22',1);assert.equal(state.dueDate,'2028-02-29');assert.equal(state.activationDate,'2028-02-22');assert.equal(state.canReport,true);});
test('history is authorized, paginated, and retained after termination',async()=>{const a=setup();a.state.properties.P.agreementStartDate=a.state.tenants.T.leaseStartDate='2025-01-01';const first=(await read(a)).data;assert.equal(first.history.length,12);assert.ok(first.nextCursor);const next=(await read(a,'tenant','&before='+first.nextCursor)).data;assert.ok(next.history.length);assert.ok(!first.history.some(row=>next.history.some(other=>other.month===row.month)));a.state.tenants.T.isActive=false;a.state.tenants.T.agreementStatus='terminated';a.state.properties.P.tenants[0].isActive=false;const historical=await read(a);assert.equal(historical.r.status,200);assert.equal(historical.data.current.canReport,false);assert.equal((await write(a)).status,409);});
test('multiple tenancies require explicit selection and remain isolated for Admin/Owner',async()=>{const a=setup(),t={...a.state.tenants.T,id:'T2',userUID:'other'};a.state.tenants.T2=t;a.state.properties.P.tenants.push(t);a.state.relationship_links.L2={...a.state.relationship_links.L,tenantId:'T2',confirmedByUID:'other'};for(const uid of ['owner','admin']){assert.equal((await read(a,uid)).data.selectTenancy,true);const response=await read(a,uid,'&tenancyId=T2');assert.equal(response.data.tenancyId,'T2');assert.equal(response.data.current.canReport,false);}assert.equal((await read(a,'tenant','&tenancyId=T2')).r.status,403);});
test('notification failure rolls back the declaration; retry is safe',async()=>{const a=setup();a.env.TEST_DB_WRITE_COLLECTION='email_deliveries';assert.equal((await write(a)).status,500);assert.equal(reports(a).length,0);delete a.env.TEST_DB_WRITE_COLLECTION;assert.equal((await write(a)).status,200);assert.equal(reports(a).length,1);});
test('unverified Owner email does not prevent the informational in-app notice',async()=>{const a=setup();a.claims.owner={emailVerified:false};assert.equal((await write(a)).status,200);assert.ok(Object.values(a.state.admin_notifications).some(n=>n.type==='rent_payment'&&n.participantUIDs?.includes('owner')));assert.ok(!Object.values(a.state.email_deliveries).some(e=>e.recipientUID==='owner'));});
test('reported month suppresses generation and queued delivery for both recipients and Admin escalation',async()=>{const a=setup(),service=a.load('@/lib/server/services/canonical-reminders');await service.stageCanonicalTenancy('T',at('2026-12-20'));const queued=Object.values(a.state.email_deliveries).filter(e=>e.canonicalReminder);assert.equal(queued.length,1);assert.equal((await write(a)).status,200);for(const e of queued)assert.equal(await service.refreshCanonicalReminder(e,at('2026-12-20')),null);const before=Object.keys(a.state.email_deliveries).length;await service.stageCanonicalTenancy('T',at('2026-12-27'));assert.equal(Object.keys(a.state.email_deliveries).length,before);assert.equal(a.emails.length,0);});
test('other months and expiry reminders are not suppressed; legacy pending/rejected claims do not suppress rent',async()=>{const a=setup(),service=a.load('@/lib/server/services/canonical-reminders');a.state.properties.P.rentPaymentClaims=[{status:'pending',month:'2027-01'},{status:'rejected',month:'2027-01'}];assert.equal((await write(a)).status,200);await service.stageCanonicalTenancy('T',at('2027-01-20'));const mail=Object.values(a.state.email_deliveries).filter(e=>e.canonicalReminder);assert.equal(mail.filter(e=>e.rentPeriod==='2027-01').length,1);assert.equal(mail.filter(e=>e.rentPeriod==='2026-12').length,0);});
test('changed contractual terms do not rewrite a report or silently suppress the changed bill',async()=>{const a=setup();assert.equal((await write(a)).status,200);const before=JSON.stringify(reports(a));a.state.properties.P.monthlyRent=a.state.tenants.T.monthlyRent='35000';assert.equal(state(a,'2026-12','2026-12-20',reports(a)[0]).status,'review_required');assert.equal((await write(a)).status,409);assert.equal(JSON.stringify(reports(a)),before);assert.equal((await read(a)).data.history.find(r=>r.month==='2026-12').termsChanged,true);});
test('source UI has one card action, accessible history/confirmation and no approval/advance workflow',()=>{const menu=fs.readFileSync('src/features/properties/ManageProperty.tsx','utf8'),ui=fs.readFileSync('src/features/properties/MonthlyRentPayments.tsx','utf8'),page=fs.readFileSync('src/features/properties/RentPaymentsPage.tsx','utf8');assert.equal((menu.match(/<TenantMonthlyRentButton/g)||[]).length,1);assert.match(menu,/Payment History/);assert.doesNotMatch(menu,/navigate\(`\/property\/\$\{encodeURIComponent\(property.id\)\}\/payments/);assert.match(ui,/Confirm Mark as Paid/);assert.match(ui,/PropBank does not transfer or independently verify payment/);assert.match(ui,/expectedVersion:period.version/);assert.match(ui,/aria-label="Payment history pages"/);assert.doesNotMatch(ui,/>Approve<|Reject Payment|Pay Rent in Advance|transaction reference|receipt upload/);assert.match(page,/router.replace/);});

test('a committed declaration between email checks cancels the final provider handoff',async()=>{const resolution=isolated().load('@/lib/rent-resolution'),today=new Date(),local=resolution.localRentDate({},today),a=setup(local),p=a.state.properties.P,t=a.state.tenants.T;p.paymentDueDate=t.paymentDueDate=String(Number(local.slice(8)));const service=a.load('@/lib/server/services/canonical-reminders');await service.stageCanonicalTenancy('T',today);const queued=Object.values(a.state.email_deliveries).find(e=>e.canonicalReminder),original=service.refreshCanonicalReminder;let checks=0;service.refreshCanonicalReminder=async(...args)=>{if(++checks===2)assert.equal((await write(a,'tenant',local.slice(0,7))).status,200);return original(...args);};await a.load('@/lib/server/services/transactional-email').recoverNotification(queued.id);assert.equal(checks,2);assert.equal(a.state.email_deliveries[queued.id].status,'cancelled');assert.equal(reports(a).length,1);assert.equal(a.emails.length,0);});
test('future bills outside the regular reminder window cannot be reported through the API',async()=>{const a=setup();assert.equal((await write(a,'tenant','2027-02')).status,409);assert.equal(reports(a).length,0);});
test('unsent legacy approval-request intents retire without notifying or altering claims',async()=>{const a=setup(),now=new Date();a.state.email_deliveries={retired:{id:'retired',kind:'notification_intent',sourceEventType:'tenancy.rent_payment_requested',status:'pending',retryCount:0,createdAt:now,recoveryAt:now,event:{eventType:'tenancy.rent_payment_requested',eventId:'old',recipients:[{uid:'owner',role:'owner'}],propertyId:'P'}}};const before=JSON.stringify(a.state.properties.P);await a.load('@/lib/server/services/transactional-email').recoverNotification('retired');assert.equal(a.state.email_deliveries.retired.status,'cancelled');assert.equal(a.emails.length,0);assert.equal(Object.keys(a.state.admin_notifications||{}).length,0);assert.equal(JSON.stringify(a.state.properties.P),before);});

function connectedRentSetup(day = '2026-12-20') {
  const a = setup(day);
  const p = a.state.properties.P;
  const t = a.state.tenants.T;

  Object.assign(t, {
    ownerUID: '',
    connectedOwnerUID: 'owner'
  });

  Object.assign(p, {
    ownerUID: '',
    createdAs: 'tenant',
    submittedByUID: 'tenant',
    connectedOwnerUID: 'owner',
    ownershipVerification: 'pending',
    tenants: [{ ...t }]
  });

  a.state.relationship_links = {
    O: {
      propertyId: 'P',
      relationship: 'owner',
      status: 'linked',
      createdByUID: 'tenant',
      candidateUID: 'owner',
      confirmedByUID: 'owner'
    }
  };

  return a;
}

test('connected owner enables rent reporting exactly seven days before due date', async () => {
  for (const [day, allowed] of [
    ['2026-12-12', false],
    ['2026-12-13', true],
    ['2026-12-21', true]
  ]) {
    const a = connectedRentSetup(day);
    const { data } = await read(a, 'tenant', '&availability=1');

    assert.equal(data.current.canReport, allowed);

    if (day === '2026-12-21') {
      assert.equal(data.current.status, 'overdue');
    }
  }
});

test('connected owner rent declaration persists without granting ownership', async () => {
  const a = connectedRentSetup();
  const before = JSON.stringify(a.state.properties.P);

  const result = await write(a);
  assert.equal(result.status, 200, await result.clone().text());

  assert.equal(reports(a).length, 1);
  assert.equal(reports(a)[0].ownerUID, 'owner');
  assert.equal(reports(a)[0].status, 'reported_paid');

  assert.equal(a.state.properties.P.ownerUID, '');
  assert.equal(JSON.stringify(a.state.properties.P), before);

  const { data } = await read(a);
  assert.equal(data.current.status, 'reported_paid');
  assert.equal(data.current.canReport, false);

  assert.equal((await write(a)).status, 200);
  assert.equal(reports(a).length, 1);
});

test('revoked or conflicting owner connections block rent reporting', async () => {
  for (const mode of ['revoked', 'conflicting']) {
    const a = connectedRentSetup();

    if (mode === 'revoked') {
      a.state.relationship_links.O.status = 'revoked';
    } else {
      a.state.relationship_links.X = {
        ...a.state.relationship_links.O,
        candidateUID: 'other-owner',
        confirmedByUID: 'other-owner'
      };
    }

    const { data } = await read(a);
    assert.equal(data.current.canReport, false);
    assert.equal((await write(a)).status, 409);
    assert.equal(reports(a).length, 0);
  }
});

test('connected owner receives payment confirmation without duplicate notifications', async () => {
  const a = connectedRentSetup();

  const result = await write(a);

  assert.equal(
    result.status,
    200,
    await result.clone().text()
  );

  const ownerIntents = () =>
    Object.values(a.state.email_deliveries || {})
      .filter(e =>
        e.kind === 'notification_intent' &&
        e.sourceEventType === 'tenancy.rent_reported_paid' &&
        e.event?.recipients?.some(
          r => r.uid === 'owner' && r.role === 'owner'
        )
      );

  assert.equal(ownerIntents().length, 1);

  assert.equal((await write(a)).status, 200);

  assert.equal(ownerIntents().length, 1);
  assert.equal(reports(a).length, 1);
});

test('connected tenant receives rent reminder and paid declaration suppresses further reminders', async () => {
  const a = connectedRentSetup('2026-12-13');

  const worker = a.load(
    '@/lib/server/services/canonical-reminders'
  );

  await worker.stageCanonicalTenancy(
    'T',
    at('2026-12-13')
  );

  const reminders = () =>
    Object.values(a.state.email_deliveries || {})
      .filter(e => e.canonicalReminder);

  assert.ok(
    reminders().some(
      e => e.recipientUID === 'tenant'
    )
  );

  assert.ok(
    !reminders().some(
      e => e.recipientUID === 'owner'
    )
  );

  const result = await write(a);

  assert.equal(
    result.status,
    200,
    await result.clone().text()
  );

  const count = reminders().length;

  await worker.stageCanonicalTenancy(
    'T',
    at('2026-12-19')
  );

  assert.equal(reminders().length, count);
});