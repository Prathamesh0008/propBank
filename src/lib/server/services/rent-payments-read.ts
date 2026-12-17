import 'server-only';
import {requireUser,AccessError} from '../auth';
import {ApiError,jsonResponse} from '../http';
import {COLLECTIONS,getDatabase} from '../firestore';
import {getFirebaseAdminAuth} from '../firebase-admin';
import {propertyMember} from './domain-contracts';
import {localRentDate} from '@/lib/rent-resolution';
import {advanceRentMonths,rentPaymentPeriod} from '@/lib/rent-payment-period';

type Data=Record<string,any>;
const idOk=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=1500&&!v.includes('/');
const rows=(q:FirebaseFirestore.QuerySnapshot):Data[]=>q.docs.map(d=>({...d.data(),id:d.id}));
export function ownerAccepted(p:Data){
 const owner=p.ownerUID;
 if(!idOk(owner))return false;
 const first=Array.isArray(p.moderationHistory)?p.moderationHistory.find((e:Data)=>e.action==='submitted'):undefined;
 const created=first?.actorUID===owner&&!p.adminIntake&&p.createdAs!=='tenant';
 const verified=p.ownershipVerification==='verified'&&(p.ownershipVerificationAudit?.ownerUID===owner||(Array.isArray(p.relationshipHistory)&&p.relationshipHistory.some((e:Data)=>e.relationship==='owner'&&e.action==='invitation_accepted'&&e.actorUID===owner)));
 return !['pending','rejected','revoked'].includes(p.ownershipVerification)&&(created||verified);
}
export function accepted(p:Data,t:Data,links:Data[]){
 const embedded=Array.isArray(p.tenants)?p.tenants.filter((e:Data)=>e.id===t.id):[];
 const matches=links.filter(l=>l.relationship==='tenant'&&l.propertyId===p.id&&l.tenantId===t.id);
 return t.propertyId===p.id&&t.ownerUID===p.ownerUID&&idOk(t.userUID)&&t.isActive===true&&!['terminated','expired','cancelled','revoked'].includes(t.status)&&!['terminated','expired','cancelled','revoked'].includes(t.agreementStatus)&&t.linkConfirmationRequired===false&&embedded.length===1&&embedded[0].userUID===t.userUID&&embedded[0].isActive===true&&embedded[0].linkConfirmationRequired===false&&matches.length===1&&matches[0].status==='linked'&&matches[0].confirmedByUID===t.userUID&&matches[0].ownerUID===p.ownerUID;
}
export async function readRentPayments(request:Request){
 const user=await requireUser(request),params=new URL(request.url).searchParams,id=params.get('propertyId'),requested=params.get('tenancyId')||'';
 if(!idOk(id)||requested&&!idOk(requested))throw new ApiError(400,'Invalid property or tenancy');
 const raw=await propertyMember(user,id);if(!raw)throw new ApiError(404,'Property not found');const p={...raw,id} as Data,db=getDatabase();
 const [tenantsSnapshot,linksSnapshot]=await Promise.all([db.collection(COLLECTIONS.tenants).where('propertyId','==',id).limit(101).get(),db.collection('relationship_links').where('propertyId','==',id).limit(101).get()]);
 if(tenantsSnapshot.docs.length>100||linksSnapshot.docs.length>100)return jsonResponse({eligible:false,reason:'Relationship requires review.'});
 const tenants=rows(tenantsSnapshot),links=rows(linksSnapshot),isOwner=p.ownerUID===user.uid,isAdmin=user.role==='admin';
 const candidates=tenants.filter(t=>isOwner||isAdmin||t.userUID===user.uid);
 if(requested&&!candidates.some(t=>t.id===requested))throw new AccessError(403,'Tenancy not permitted');
 if(p.isActive!==true||p.status==='inactive'||['terminated','expired','cancelled'].includes(p.agreementStatus))return jsonResponse({eligible:false,reason:'This relationship is not active.'});
 if(!ownerAccepted(p))return jsonResponse({eligible:false,reason:'Owner acceptance needs review.'});
 const owner=await db.collection(COLLECTIONS.users).doc(p.ownerUID).get();if(!owner.exists||owner.data()?.isActive===false)return jsonResponse({eligible:false,reason:'Owner account needs review.'});
 try{if((await getFirebaseAdminAuth().getUser(p.ownerUID)).disabled)return jsonResponse({eligible:false,reason:'Owner account needs review.'});}catch(error){if((error as {code?:string}).code==='auth/user-not-found')return jsonResponse({eligible:false,reason:'Owner account needs review.'});throw error;}
 const valid:Data[]=[];
 for(const tenant of candidates){if(!accepted(p,tenant,links))continue;const account=await db.collection(COLLECTIONS.users).doc(tenant.userUID).get();if(!account.exists||account.data()?.isActive===false)continue;try{if(!(await getFirebaseAdminAuth().getUser(tenant.userUID)).disabled)valid.push(tenant);}catch(error){if((error as {code?:string}).code!=='auth/user-not-found')throw error;}}
 if(!valid.length)return jsonResponse({eligible:false,reason:'Tenant acceptance or tenancy confirmation is pending.'});
 if(params.get('availability')==='1')return jsonResponse({eligible:true});
 if(!requested&&(isOwner||isAdmin)&&candidates.filter(t=>t.isActive===true).length>1)return jsonResponse({eligible:true,selectTenancy:true,tenancies:valid.map(t=>({id:t.id,name:[t.firstName,t.lastName].filter(Boolean).join(' ')||'Tenant'}))});
 const tenant=requested?valid.find(t=>t.id===requested):valid[0];if(!tenant)throw new AccessError(403,'Tenancy not permitted');
 const today=localRentDate(p),month=today.slice(0,7),ambiguousCurrent=!!p.rentLedger?.[month]&&!p.rentLedgersByTenancy?.[tenant.id]?.[month]&&!tenant.rentLedger?.[month],current=rentPaymentPeriod(p,tenant,month,today,tenants.filter(t=>t.isActive===true).length);
 // Only explicitly scoped records have unambiguous ownership; never infer a payment from a missing row.
 const scoped=p.rentLedgersByTenancy?.[tenant.id],legacy=tenant.rentLedger;
 const ledger={...(legacy&&typeof legacy==='object'?legacy:{}),...(scoped&&typeof scoped==='object'?scoped:{})};
 const recorded=Object.entries(ledger).filter(([m,v])=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m)&&v&&typeof v==='object'&&['paid','partial'].includes((v as Data).status)).sort(([a],[b])=>b.localeCompare(a));
 const history=recorded.slice(0,120).map(([m,v])=>({month:m,status:(v as Data).status,amountPaid:typeof (v as Data).amountPaid==='number'?(v as Data).amountPaid:null}));
 const claims=Array.isArray(p.rentPaymentClaims)?p.rentPaymentClaims.filter((c:Data)=>c.propertyId===id&&c.tenancyId===tenant.id&&c.tenantUID===tenant.userUID).reverse().sort((a:Data,b:Data)=>Number(b.status==='pending')-Number(a.status==='pending')).slice(0,200).map((c:Data)=>({id:c.id,month:c.month,amountPaise:c.amountPaise,status:c.status,reason:c.reason||'',tenantName:[tenant.firstName,tenant.lastName].filter(Boolean).join(' ')||'Tenant'})):[];
 const advances=!isAdmin&&!isOwner?advanceRentMonths(today).flatMap(m=>{const period=rentPaymentPeriod(p,tenant,m,today,tenants.filter(t=>t.isActive===true).length);if(period.state!=='eligible'||Number(period.balance.outstanding)<=0||p.rentLedger?.[m]&&!p.rentLedgersByTenancy?.[tenant.id]?.[m]&&!tenant.rentLedger?.[m]||claims.some(c=>c.month===m&&c.status==='pending'))return [];return [{month:m,amount:period.coverage.resolved.amount,outstanding:period.balance.outstanding}];}):[];
 return jsonResponse({eligible:true,role:isAdmin?'admin':isOwner?'owner':'tenant',tenancyId:tenant.id,ledgerVersion:Number(p.rentLedgerVersion||0),propertyName:[p.buildingName||p.title,p.unitNumber].filter(Boolean).join(' · '),current:current.state==='eligible'&&!ambiguousCurrent?{month,amount:current.coverage.resolved.amount,outstanding:current.balance.outstanding,dueDate:current.coverage.resolved.dueDate,status:current.balance.status}:null,reason:current.state==='eligible'&&!ambiguousCurrent?undefined:'Rent terms or records require review.',history,claims,advances,historyTruncated:recorded.length>120,historyNeedsReview:!!(p.rentLedger&&typeof p.rentLedger==='object'&&Object.keys(p.rentLedger).length)});
}
