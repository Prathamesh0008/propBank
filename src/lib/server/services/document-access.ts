import 'server-only';
import {AccessError, type AuthenticatedUser} from '../auth';
import type {RecordData} from './contracts';
import {getDatabase,COLLECTIONS} from '../firestore';
import {authorizedOwnerUID} from '../permissions';

export const DOCUMENT_SCOPES=['property','tenancy','private','admin'] as const;
export function documentScope(document:RecordData){return typeof document.sharingScope==='string'?document.sharingScope:'';}

// Treat every document on a Pre-Leased property as private evidence regardless of
// the client-supplied type. A server-stamped scope survives later purpose changes.
export const PRE_LEASED_EVIDENCE = 'pre_leased_evidence';
export function privateLeaseEvidence(document: RecordData, property: RecordData) {
  return property.listingType === 'pre_leased' || document.accessScope === PRE_LEASED_EVIDENCE;
}
export function canReadLeaseEvidence(user: AuthenticatedUser, property: RecordData) {
  return user.role === 'admin' || !!authorizedOwnerUID(property) && authorizedOwnerUID(property) === user.uid;
}
export function requireDocumentAccess(user: AuthenticatedUser, document: RecordData, property: RecordData) {
  if (privateLeaseEvidence(document, property) && !canReadLeaseEvidence(user, property)) throw new AccessError(403, 'Document access required');
  const scope=documentScope(document);
  if(!scope)return; // Preserve existing, unclassified historical records.
  if(!DOCUMENT_SCOPES.includes(scope as typeof DOCUMENT_SCOPES[number]))throw new AccessError(403,'Document scope requires review');
  if(user.role==='admin')return;
  if(scope==='admin'||scope==='private'&&document.userId!==user.uid)throw new AccessError(403,'Document access required');
  if(scope==='tenancy'&&user.uid!==authorizedOwnerUID(property)&&!((property.tenants||[]) as RecordData[]).some(t=>t.id===document.tenancyId&&t.userUID===user.uid&&t.isActive===true&&t.linkConfirmationRequired!==true))throw new AccessError(403,'This document belongs to another tenancy');
}

export async function checkDocumentAccess(user:AuthenticatedUser,document:RecordData,property:RecordData,tx?:FirebaseFirestore.Transaction){
 requireDocumentAccess(user,document,property);
 const scope=documentScope(document);if(!scope||user.role==='admin'||user.uid===authorizedOwnerUID(property))return;
 if(user.token.email_verified!==true)throw new AccessError(403,'Verify your account email before accessing shared documents');
 if(scope!=='tenancy'){
  const query=getDatabase().collection(COLLECTIONS.tenants).where('propertyId','==',String(document.propertyId)).limit(51),page=tx?await tx.get(query):await query.get();
  if(page.docs.length>50)throw new AccessError(403,'Tenancy access requires administrator review');
  if(page.docs.length&&!page.docs.some(doc=>{const t=doc.data();return t.userUID===user.uid&&t.ownerUID===property.ownerUID&&t.isActive===true&&t.linkConfirmationRequired!==true;}))throw new AccessError(403,'An active confirmed tenancy is required');
  if(!page.docs.length&&!((property.tenants||[]) as RecordData[]).some(t=>t.isActive===true&&t.linkConfirmationRequired!==true&&(t.userUID===user.uid||!t.userUID&&typeof t.email==='string'&&t.email.toLowerCase()===String(user.token.email||'').toLowerCase())))throw new AccessError(403,'An active confirmed tenancy is required');
  return;
 }
 const ref=getDatabase().collection(COLLECTIONS.tenants).doc(String(document.tenancyId||''));
 const snapshot=tx?await tx.get(ref):await ref.get(),tenant=snapshot.data();
 if(user.token.email_verified!==true||!tenant||tenant.userUID!==user.uid||tenant.propertyId!==document.propertyId||tenant.ownerUID!==property.ownerUID||tenant.isActive!==true||tenant.linkConfirmationRequired===true)throw new AccessError(403,'An active confirmed tenancy is required');
}

export async function validateDocumentSharing(user:AuthenticatedUser,document:RecordData,property:RecordData,tx?:FirebaseFirestore.Transaction){
 const scope=documentScope(document);if(!scope)return;
 if(!DOCUMENT_SCOPES.includes(scope as typeof DOCUMENT_SCOPES[number])||scope==='admin'&&user.role!=='admin')throw new AccessError(403,'Document sharing is not permitted');
 if(scope==='tenancy'&&['pre_leased','manage'].includes(String(property.listingType)))throw new AccessError(403,'Documents for this property are restricted to Owner and Admin');
 if(scope!=='tenancy'){if(document.tenancyId)throw new AccessError(403,'Unexpected tenancy reference');return;}
 const id=String(document.tenancyId||'');if(!id||id.includes('/')||id.length>1500)throw new AccessError(403,'Choose an active confirmed tenancy');
 const ref=getDatabase().collection(COLLECTIONS.tenants).doc(id),snapshot=tx?await tx.get(ref):await ref.get(),tenant=snapshot.data();
 if(!tenant||tenant.propertyId!==document.propertyId||tenant.ownerUID!==property.ownerUID||tenant.isActive!==true||tenant.linkConfirmationRequired===true||!tenant.userUID||!((property.tenants||[]) as RecordData[]).some((t:RecordData)=>t.id===id&&t.userUID===tenant.userUID&&t.isActive===true&&t.linkConfirmationRequired!==true)||user.role!=='admin'&&user.uid!==authorizedOwnerUID(property)&&user.uid!==tenant.userUID)throw new AccessError(403,'Choose an active confirmed tenancy');
}
