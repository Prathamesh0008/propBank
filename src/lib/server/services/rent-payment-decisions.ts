import 'server-only';
import {createHash} from 'node:crypto';
import {requireUser,AccessError} from '../auth';
import {ApiError,jsonResponse} from '../http';
import {COLLECTIONS,getDatabase} from '../firestore';
import {getFirebaseAdminAuth} from '../firebase-admin';
import {readObject} from './domain-contracts';
import {accepted,ownerAccepted} from './rent-payments-read';
import {advanceRentMonths,rentPaymentPeriod} from '@/lib/rent-payment-period';
import {localRentDate} from '@/lib/rent-resolution';
import {stagePropertyActivity} from './property-activity';
import {dispatchNotificationIntents} from './transactional-email';
import {isRecord} from './contracts';

type Data=Record<string,any>;
const valid=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=1500&&!v.includes('/');
const docs=(q:FirebaseFirestore.QuerySnapshot):Data[]=>q.docs.map(d=>({...d.data(),id:d.id}));
const fingerprint=(month:string,v:any)=>createHash('sha256').update(JSON.stringify([month,v.coverage.contractStart,v.coverage.contractEnd,v.coverage.contractVersion,v.coverage.resolved.amount,v.coverage.resolved.dueDate])).digest('hex');
export async function decideRentPayment(request:Request){
 const user=await requireUser(request),body=await readObject(request,8192),id=body.propertyId,tenancyId=body.tenancyId,action=body.action,key=request.headers.get('Idempotency-Key')||'';
 if(!valid(id)||!valid(tenancyId)||typeof action!=='string'||!['submit','approve','reject'].includes(action)||!/^[A-Za-z0-9_-]{16,128}$/.test(key))throw new ApiError(400,'Invalid payment request');
 const reason=typeof body.reason==='string'?body.reason.trim():'';if(reason.length>300||action==='reject'&&!reason)throw new ApiError(400,'Enter a short rejection reason');
 if(action!=='submit'&&!valid(body.claimId))throw new ApiError(400,'Invalid payment request');
 const db=getDatabase(),ref=db.collection(COLLECTIONS.properties).doc(id),claimId=action==='submit'?createHash('sha256').update(`rent-payment:${id}:${user.uid}:${key}`).digest('hex'):body.claimId;let result='',intentIds:string[]=[];
 await db.runTransaction(async tx=>{
  intentIds=[];const propertyDoc=await tx.get(ref);if(!propertyDoc.exists)throw new ApiError(404,'Property not found');const p={...propertyDoc.data(),id} as Data;
  if(p.isActive!==true||p.status==='inactive'||['terminated','expired','cancelled'].includes(p.agreementStatus)||!ownerAccepted(p))throw new ApiError(409,'Property relationship needs review');
  if(action==='submit'&&(user.role==='admin'||user.uid===p.ownerUID)||action!=='submit'&&(user.role==='admin'||user.uid!==p.ownerUID))throw new AccessError(403,'Payment action not permitted');
  const [tenantDoc,tenancyPage,linkPage,ownerProfile]=await Promise.all([tx.get(db.collection(COLLECTIONS.tenants).doc(tenancyId)),tx.get(db.collection(COLLECTIONS.tenants).where('propertyId','==',id).limit(101)),tx.get(db.collection('relationship_links').where('propertyId','==',id).limit(101)),tx.get(db.collection(COLLECTIONS.users).doc(p.ownerUID))]);
  if(!tenantDoc.exists||tenancyPage.docs.length>100||linkPage.docs.length>100)throw new ApiError(409,'Tenancy requires review');const tenant={...tenantDoc.data(),id:tenancyId} as Data,links=docs(linkPage);
  if(!accepted(p,tenant,links)||action==='submit'&&tenant.userUID!==user.uid)throw new AccessError(403,'Tenancy not permitted');
  const tenantProfile=await tx.get(db.collection(COLLECTIONS.users).doc(tenant.userUID));if(!ownerProfile.exists||ownerProfile.data()?.isActive===false||!tenantProfile.exists||tenantProfile.data()?.isActive===false)throw new ApiError(409,'Account requires review');
  try{const [o,t]=await Promise.all([getFirebaseAdminAuth().getUser(p.ownerUID),getFirebaseAdminAuth().getUser(tenant.userUID)]);if(o.disabled||t.disabled)throw new ApiError(409,'Account requires review');}catch(error){if((error as {code?:string}).code==='auth/user-not-found')throw new ApiError(409,'Account requires review');throw error;}
  if(p.rentPaymentClaims!==undefined&&!Array.isArray(p.rentPaymentClaims))throw new ApiError(409,'Payment history requires review');const claims:Data[]=p.rentPaymentClaims||[];if(claims.length>200||action==='submit'&&claims.length>=200)throw new ApiError(409,'Payment history requires review');
  const today=localRentDate(p),month=action==='submit'?body.month:claims.find(c=>c.id===claimId)?.month;
  if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||(month>today.slice(0,7)&&!advanceRentMonths(today).includes(month)))throw new ApiError(400,'Select an eligible rent month');
  const period=rentPaymentPeriod(p,tenant,month,today,docs(tenancyPage).filter(t=>t.isActive===true).length);if(period.state!=='eligible')throw new ApiError(409,'Rent terms require review');
  const existing=claims.find(c=>c.id===claimId);
  if(action==='submit'&&existing){if(existing.tenantUID!==user.uid||existing.tenancyId!==tenancyId||existing.month!==month)throw new ApiError(409,'Request already used');result=existing.status;return;}
  if(action==='submit'&&claims.some(c=>c.tenancyId===tenancyId&&c.month===month&&c.status==='pending'))throw new ApiError(409,'A payment for this month is already awaiting approval');
  if(action!=='submit'&&(!existing||existing.tenancyId!==tenancyId||existing.tenantUID!==tenant.userUID))throw new ApiError(404,'Payment request not found');
  if(action!=='submit'&&existing.reviewKey===key){if(existing.decision!==action||existing.reason!==reason)throw new ApiError(409,'Request already used');result=existing.status;return;}
  if(action!=='submit'&&existing.status!=='pending')throw new ApiError(409,'Payment request already reviewed');
  const now=new Date(),balancePaise=Math.round(Number(period.balance.outstanding)*100);if(action!=='reject'&&(!Number.isSafeInteger(balancePaise)||balancePaise<=0))throw new ApiError(409,'Rent balance requires review');
  let updated:Data,ledger:Data|undefined;
  if(action==='submit')updated={id:claimId,propertyId:id,tenancyId,tenantUID:user.uid,ownerUID:p.ownerUID,month,amountPaise:balancePaise,status:'pending',contractFingerprint:fingerprint(month,period),createdAt:now,updatedAt:now};
  else {
   if(action==='approve'){
    if(!valid(existing.ownerUID)||existing.ownerUID!==p.ownerUID)throw new ApiError(409,'Ownership changed or is unverified; reconcile this payment before approval');
    if(existing.contractFingerprint!==fingerprint(month,period)||existing.amountPaise!==balancePaise||!Number.isInteger(body.ledgerVersion)||body.ledgerVersion!==Number(p.rentLedgerVersion||0))throw new ApiError(409,'Rent or agreement changed; review before approval');
    if(p.rentLedgersByTenancy!==undefined&&!isRecord(p.rentLedgersByTenancy)||p.rentLedgersByTenancy?.[tenancyId]!==undefined&&!isRecord(p.rentLedgersByTenancy[tenancyId])||p.rentLedger!==undefined&&!isRecord(p.rentLedger)||tenant.rentLedger!==undefined&&!isRecord(tenant.rentLedger))throw new ApiError(409,'Rent ledger requires review');
    const old=p.rentLedgersByTenancy?.[tenancyId]?.[month]??tenant.rentLedger?.[month];if(old!==undefined&&!isRecord(old)||p.rentLedger?.[month]||old&&(old.status==='paid'||old.status==='partial'||Number(old.amountPaid||0)>0)||claims.some(c=>c.id!==claimId&&c.tenancyId===tenancyId&&c.month===month&&c.status==='approved'))throw new ApiError(409,'Existing payment requires reconciliation');
    if(p.rentLedgerHistory!==undefined&&!Array.isArray(p.rentLedgerHistory)||Array.isArray(p.rentLedgerHistory)&&p.rentLedgerHistory.length>=500)throw new ApiError(409,'Rent history requires review');
    const amount=Number(period.balance.amount),record={...(old||{}),month,expectedRent:amount,amountPaid:amount,outstandingBalance:0,dueDate:period.balance.dueDate,status:'paid',updatedAt:now,actorUID:user.uid,lastPaymentClaimId:claimId};
    ledger={rentLedgersByTenancy:{...(p.rentLedgersByTenancy||{}),[tenancyId]:{...(p.rentLedgersByTenancy?.[tenancyId]||{}),[month]:record}},rentLedgerVersion:Number(p.rentLedgerVersion||0)+1,rentLedgerHistory:[...(p.rentLedgerHistory||[]),{month,status:'paid',tenancyId,actorUID:user.uid,at:now,previousEntry:old||null,claimId}]};
   }
   updated={...existing,status:action==='approve'?'approved':'rejected',reason,reviewKey:key,decision:action,reviewerUID:user.uid,reviewedAt:now,updatedAt:now};
  }
  const details=action==='submit'?`Rent for ${month}, ₹${(updated.amountPaise/100).toLocaleString('en-IN')}, marked as paid; verify before approval.`:action==='approve'?`Rent for ${month} was approved.`:`Rent for ${month} was rejected: ${reason}`;
  const event=await stagePropertyActivity(tx,user,p,{id:`${claimId}:${action}`,eventType:action==='submit'?'tenancy.rent_payment_requested':'tenancy.rent_payment_reviewed',type:'rent_payment',title:action==='submit'?'Rent Payment Approval Required':'Rent payment reviewed',details,status:updated.status,tenantUIDs:[tenant.userUID],notifyOwner:action==='submit'});
  tx.update(ref,{...(ledger||{}),rentPaymentClaims:action==='submit'?[...claims,updated]:claims.map(c=>c.id===claimId?updated:c)});event.write();intentIds.push(...event.ids);result=updated.status;
 });
 dispatchNotificationIntents(intentIds);return jsonResponse({success:true,id:claimId,status:result});
}
