import 'server-only';
import {createHash} from 'node:crypto';
import {requireUser,AccessError,type AuthenticatedUser} from '../auth';
import {ApiError,jsonResponse} from '../http';
import {getDatabase,COLLECTIONS} from '../firestore';
import {authorizedOwnerUID} from '../permissions';
import {getFirebaseAdminAuth} from '../firebase-admin';
import {readObject} from './domain-contracts';
import {
  accepted,
  ownerAccepted,
  rentConnectedOwner
} from './rent-payment-relationships';
import {localRentDate,rentContract,rentDate} from '@/lib/rent-resolution';
import {monthlyRentState,rentMonthOffset} from '@/lib/monthly-rent-report';
import {stagePropertyActivity} from './property-activity';
import {
  dispatchNotificationIntents,
  stageUserEvent
} from './transactional-email';
type Data=Record<string,any>;
const valid=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=1500&&!v.includes('/');
const monthOk=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v)&&Number(v.slice(0,4))>=1900;
export const rentReportCollection=(id:string)=>getDatabase().collection(`tenants/${id}/rent_payment_reports`);
const rows=(s:FirebaseFirestore.QuerySnapshot):Data[]=>s.docs.map(d=>({...d.data(),id:d.id}));
async function accountActive(uid:string){const p=await getDatabase().collection(COLLECTIONS.users).doc(uid).get();if(!p.exists||p.data()?.isActive===false)return false;try{return !(await getFirebaseAdminAuth().getUser(uid)).disabled;}catch(e){if((e as {code?:string}).code==='auth/user-not-found')return false;throw e;}}
function relationshipReason(
  p: Data,
  t: Data,
  links: Data[]
) {
  if (
    p.isActive !== true ||
    p.status === 'inactive' ||
    ['terminated', 'expired', 'cancelled', 'revoked']
      .includes(p.agreementStatus)
  ) {
    return 'This property or agreement is not active.';
  }

  if (rentConnectedOwner(p, t, links)) {
    return '';
  }

  if (!ownerAccepted(p)) {
    return p.createdAs === 'tenant' && p.connectedOwnerUID
      ? 'Owner connection record needs review.'
      : 'Owner acceptance needs review.';
  }

  if (!accepted(p, t, links)) {
    return 'Tenant acceptance or tenancy confirmation is pending.';
  }

  return '';
}
const timestamp=(v:any)=>v?.toDate?.()?.toISOString()||(v instanceof Date?v.toISOString():typeof v==='string'?v:null);
const version=(terms:string)=>createHash('sha256').update(terms).digest('hex');
function publicPeriod(v:Data){const {terms,...safe}=v;return {...safe,...(terms?{version:version(terms)}:{})};}
export async function readMonthlyRent(request:Request){
 const user=await requireUser(request),q=new URL(request.url).searchParams,id=q.get('propertyId'),requested=q.get('tenancyId')||'',cursor=q.get('before')||'';
 if(!valid(id)||requested&&!valid(requested)||cursor&&!monthOk(cursor))throw new ApiError(400,'Invalid property, tenancy or history page');
 const db=getDatabase(),doc=await db.collection(COLLECTIONS.properties).doc(id).get();if(!doc.exists)throw new ApiError(404,'Property not found');const p={...doc.data(),id} as Data;
 const [ts,ls]=await Promise.all([db.collection(COLLECTIONS.tenants).where('propertyId','==',id).limit(101).get(),db.collection('relationship_links').where('propertyId','==',id).limit(101).get()]);
 if(ts.docs.length>100||ls.docs.length>100)throw new ApiError(409,'Tenancy relationships require review');
 const tenancies=rows(ts),links=rows(ls),role=user.role==='admin'?'admin':authorizedOwnerUID(p)===user.uid?'owner':'tenant';
 const authorized=tenancies.filter(t=>role!=='tenant'||t.userUID===user.uid);
 if(role==='tenant'&&p.listingType==='manage')throw new AccessError(403,'Owner access required');
 if(!authorized.length||requested&&!authorized.some(t=>t.id===requested))throw new AccessError(403,'Tenancy not permitted');
 if(!requested&&authorized.length>1)return jsonResponse({eligible:false,selectTenancy:true,role,reason:'Select the correct tenancy.',tenancies:authorized.map(t=>({id:t.id,name:[t.firstName,t.lastName].filter(Boolean).join(' ')||'Tenant'}))});
 const tenant=authorized.find(t=>t.id===requested)||authorized[0];let reason=relationshipReason(p,tenant,links);
 const rentOwnerUID =
  rentConnectedOwner(p, tenant, links) || p.ownerUID;

if (
  !reason &&
  (
    !await accountActive(rentOwnerUID) ||
    !await accountActive(tenant.userUID)
  )
) {
  reason = 'Owner or tenant account needs review.';
}
 const today=localRentDate(p),month=today.slice(0,7),count=tenancies.filter(t=>t.isActive===true).length;
 const reports=rentReportCollection(tenant.id),currentDoc=await reports.doc(month).get(),nextMonth=rentMonthOffset(month,1),nextDoc=await reports.doc(nextMonth).get();
 const current=monthlyRentState(p,tenant,month,today,count,currentDoc.data()),next=monthlyRentState(p,tenant,nextMonth,today,count,nextDoc.data());
 const chosen=current.status==='reported_paid'||current.status==='settled'?next.canReport?next:current:current;
 const available=(v:Data)=>publicPeriod({...v,canReport:!reason&&role==='tenant'&&v.canReport,reason:reason||v.reason});
 const result:Data={eligible:!reason,reason:reason||undefined,role,tenancyId:tenant.id,propertyName:[p.buildingName||p.title,p.unitNumber].filter(Boolean).join(' · '),current:available(chosen),canReport:!reason&&role==='tenant'&&chosen.canReport};
 if(q.get('availability')==='1')return jsonResponse(result);
 const scoped=p.rentLedgersByTenancy?.[tenant.id]||{},embedded=tenant.rentLedger||{},ledger={...embedded,...scoped};
 const claims=Array.isArray(p.rentPaymentClaims)?p.rentPaymentClaims.filter((c:Data)=>c.propertyId===id&&c.tenancyId===tenant.id&&c.tenantUID===tenant.userUID):[];
 const contract=rentContract(p,tenant),starts=[contract,...(Array.isArray(contract.rentAgreementSnapshots)?contract.rentAgreementSnapshots:[])].map((c:Data)=>rentDate(c.rentEffectiveFrom||c.agreementStartDate)).filter(Boolean).map((v:string)=>v.slice(0,7));
 const savedMonths=[...Object.keys(ledger),...claims.map((c:Data)=>c.month)].filter(monthOk);
 const latestReport=await reports.orderBy('__name__','desc').limit(1).get();if(latestReport.docs[0]&&monthOk(latestReport.docs[0].id))savedMonths.push(latestReport.docs[0].id);
 const upper=[month,...savedMonths,...(next.canReport?[nextMonth]:[])].sort().at(-1)!,lower=[month,...starts,...savedMonths].sort()[0];
 const first=cursor?rentMonthOffset(cursor,-1):upper,months=Array.from({length:12},(_,i)=>rentMonthOffset(first,-i)).filter(m=>m>=lower);
 const snapshots=await Promise.all(months.map(m=>reports.doc(m).get()));
 const history=months.map((m,i)=>{const report=snapshots[i].data(),state=monthlyRentState(p,tenant,m,today,count,report),entry=ledger[m],related=claims.filter((c:Data)=>c.month===m);
  const declaration=report&&report.propertyId===id&&report.tenancyId===tenant.id&&report.tenantUID===tenant.userUID&&report.status==='reported_paid'?{status:'reported_paid',markedAt:timestamp(report.reportedAt),amountPaise:report.amountPaise,termsChanged:state.status==='review_required'}:null;
  const paid=entry?.status==='paid',partial=entry?.status==='partial';
  return {...publicPeriod(state),contractualAmount:(state as Data).amount||null,month:m,status:declaration?'reported_paid':paid?'settled':state.status==='review_required'?'review_required':partial?'partial':'outstanding',markedAt:declaration?.markedAt||null,recordedAmountPaid:typeof entry?.amountPaid==='number'&&Number.isFinite(entry.amountPaid)&&entry.amountPaid>=0?entry.amountPaid:null,ledgerStatus:typeof entry?.status==='string'?entry.status:null,amount:declaration?Number(declaration.amountPaise)/100:paid||partial?typeof entry.amountPaid==='number'?entry.amountPaid:paid?Number(entry.expectedRent)||null:null:state.status==='review_required'?null:Number((state as Data).outstanding),canReport:!reason&&role==='tenant'&&state.canReport,termsChanged:declaration?.termsChanged||false,claims:related.map((c:Data)=>({id:c.id,status:c.status,amountPaise:Number.isSafeInteger(c.amountPaise)?c.amountPaise:null,reason:typeof c.reason==='string'?c.reason:'',reviewedAt:timestamp(c.reviewedAt)}))};});
 return jsonResponse({...result,history,nextCursor:months.length&&months.at(-1)!>lower?months.at(-1):null,historyNeedsReview:!!Object.keys(p.rentLedger||{}).length,claims:[]});
}
/** A declaration is immutable and never writes canonical ledger amounts. */
export async function reportMonthlyRentPaid(request:Request){
 const user=await requireUser(request),body=await readObject(request,4096),id=body.propertyId,tenancyId=body.tenancyId,month=body.month;
 if(body.action!=='report_paid')throw new ApiError(410,'The approval and advance-payment workflow is retired.','PAYMENT_WORKFLOW_RETIRED');
 if(!valid(id)||!valid(tenancyId)||!monthOk(month)||typeof body.expectedVersion!=='string'||!/^[a-f0-9]{64}$/.test(body.expectedVersion)||Object.keys(body).some(k=>!['propertyId','tenancyId','month','action','expectedVersion'].includes(k)))throw new ApiError(400,'Invalid monthly rent request');
 if(user.role==='admin')throw new AccessError(403,'Only the confirmed Tenant can declare rent paid');
 const db=getDatabase(),ref=db.collection(COLLECTIONS.properties).doc(id),reportRef=rentReportCollection(tenancyId).doc(month);let intents:string[]=[];
 await db.runTransaction(async tx=>{
  intents=[];const [pd,td,ts,ls,existing]=await Promise.all([tx.get(ref),tx.get(db.collection(COLLECTIONS.tenants).doc(tenancyId)),tx.get(db.collection(COLLECTIONS.tenants).where('propertyId','==',id).limit(101)),tx.get(db.collection('relationship_links').where('propertyId','==',id).limit(101)),tx.get(reportRef)]);
  if(!pd.exists||!td.exists)throw new AccessError(403,'Confirmed tenancy required');const p={...pd.data(),id} as Data,t={...td.data(),id:tenancyId} as Data;
  if(p.ownerUID===user.uid||t.userUID!==user.uid)throw new AccessError(403,'Only the confirmed Tenant can declare rent paid');
  if(p.listingType==='manage')throw new AccessError(403,'Owner access required');
  if(ts.docs.length>100||ls.docs.length>100)throw new ApiError(409,'Tenancy relationships require review');const links = rows(ls);
const why = relationshipReason(p, t, links);

if (why) throw new ApiError(409, why);

const connectedOwnerUID = rentConnectedOwner(p, t, links);
const rentOwnerUID = connectedOwnerUID || p.ownerUID;

if (!valid(rentOwnerUID) || rentOwnerUID === user.uid) {
  throw new AccessError(403, 'Confirmed tenancy required');
}
  const [op,tp]=await Promise.all([tx.get(db.collection(COLLECTIONS.users).doc(rentOwnerUID)),tx.get(db.collection(COLLECTIONS.users).doc(t.userUID))]);
  if(!op.exists||op.data()?.isActive===false||!tp.exists||tp.data()?.isActive===false)throw new ApiError(409,'Account requires review');
  try{const [o,a]=await Promise.all([getFirebaseAdminAuth().getUser(rentOwnerUID),getFirebaseAdminAuth().getUser(t.userUID)]);if(o.disabled||a.disabled)throw new ApiError(409,'Account requires review');}catch(e){if((e as {code?:string}).code==='auth/user-not-found')throw new ApiError(409,'Account requires review');throw e;}
  const state=monthlyRentState(p,t,month,localRentDate(p),rows(ts).filter(x=>x.isActive===true).length,existing.data());
  if(existing.exists&&state.status==='reported_paid')return;
  if(!state.canReport)throw new ApiError(409,state.reason||'This month cannot be marked paid');
  const snapshot=state as Data,now=new Date();
  if(version(snapshot.terms)!==body.expectedVersion)throw new ApiError(409,'Rent terms or balance changed. Refresh and review the month before confirming.');
 const details =
  `Tenant has marked the rent for ${month} as paid. ` +
  `Property reference: ${id}. ` +
  `This is a Tenant declaration only; payment has not been independently verified.`;

const event = await stagePropertyActivity(tx, user, p, {
  id: `reported:${month}:${tenancyId}`,
  eventType: 'tenancy.rent_reported_paid',
  type: 'rent_payment',
  title: 'Rent marked as paid by Tenant',
  details,
  status: 'reported_paid',
  tenantScope: 'none',
  notifyOwner: !connectedOwnerUID
});

const connectedNotice = connectedOwnerUID
  ? await stageUserEvent(tx, {
      actorUID: user.uid,
      propertyActivity: true,
      eventType: 'tenancy.rent_reported_paid',
      eventId: `connected-rent:${id}:${tenancyId}:${month}`,
      recipients: [
        { uid: connectedOwnerUID, role: 'owner' }
      ],
      propertyId: id,
      recordId: tenancyId,
      templateId: 'property-activity',
      subject: 'PropBank — Rent marked as paid',
      title: 'Rent marked as paid by Tenant',
      bodyHtml: `<p>Tenant has marked rent for ${month} as paid. This is a Tenant declaration only.</p>`,
      bodyText: details,
      action: {
        label: 'View connections',
        path: '/manage-property'
      }
    })
  : null;

tx.create(reportRef, {
  propertyId: id,
  tenancyId,
  tenantUID: user.uid,
  ownerUID: rentOwnerUID,
  month,
  status: 'reported_paid',
  amountPaise: snapshot.amountPaise,
  outstandingPaise: Math.round(
    Number(snapshot.outstanding) * 100
  ),
  dueDate: snapshot.dueDate,
  terms: snapshot.terms,
  reportedAt: now,
  actorUID: user.uid
});

event.write();
connectedNotice?.write();

intents = [
  ...event.ids,
  ...(connectedNotice?.id ? [connectedNotice.id] : [])
];
 });
 dispatchNotificationIntents(intents);return jsonResponse({success:true,status:'reported_paid',month});
}
