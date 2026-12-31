import {validBhk,parseBhkSelections,serializeBhkSelections,matchesBhk} from '@/lib/property-bhk';
import {tenantIntakeBlocked} from '@/lib/tenant-intake-state';
import {propertyHasActiveTenancy,changedTenancyField,ACTIVE_TENANCY_EDIT_NOTICE} from '@/lib/property-tenancy-edit';
import {publicPropertyLocation,publicPropertyTitle} from '@/lib/public-property-location';
import {assertPersonalAddressKeys} from '@/lib/personal-address';
import {resolvePropertyAddress} from '@/lib/property-address';
import {stagePropertyActivity} from './property-activity';
import {sameRentSchedule,rentContract,rentDate,resolveRent,localRentDate} from '@/lib/rent-resolution';
import {acceptedOwnerConnection,documentPage,documentsById,pageOptions,memberPropertyPage} from '../query-pages';
import {stagePropertyParticipantEvents} from './property-effects';
import {dispatchNotificationIntents} from './transactional-email';
import {guardRentFields,reconcileRentTerms,rentProtectedFields} from './rent-terms';
import {PRE_LEASED_EVIDENCE} from './document-access';
import {validatePropertyMoney,validatePropertyRentSchedule} from './property-validation';
import {stageAdminLifecycle,propertyLifecycleEvents} from './admin-lifecycle';
import 'server-only';
import {normalizePurpose,purposeFields,leaseExpired} from '@/lib/property-purpose';
import {recordRead} from '../read-budget';
import { normalizeEmailAddress } from '@/lib/email-address';
import {normalizeNextAgreementDraft,sameNextAgreementDraft,validateNextAgreementDraft} from '@/lib/next-agreement-draft';
import {propertyCategory as parsePropertyCategory,PROPERTY_CONFIGURATIONS,PROPERTY_STRUCTURES,LEGACY_PROPERTY_STRUCTURES,structureUsesPlotArea,validPropertyStructure} from '@/lib/property-category';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { Query, DocumentSnapshot } from 'firebase-admin/firestore';
import {publicListing} from '../../listing-policy';
import { AccessError, requireUser } from '../auth';
import { COLLECTIONS, SITE_SETTINGS_DOCUMENT, getDatabase } from '../firestore';
import { authorizedOwnerUID, requireOwnerOrAdmin, requireSelfOrAdmin, isPropertyTenant, isTenantSubmittedPropertyManager } from '../permissions';
import { ApiError, jsonResponse } from '../http';
import { projections } from './go-contracts';
import { model, storeModel, propertyReadValues, propertyResponse, publicPropertyResponse, ownerReviewFields, wireValue, isRecord, stringValue as s, type RecordData } from './contracts';
import { schemas } from './go-contracts';
import { getUser } from './users';
import { getFirebaseAdminAuth } from '../firebase-admin';
import { uploadPropertyImages } from './property-images';
import {prepareMediaBindings,restoreFileReferences} from './media';
import {readObject} from './domain-contracts';
import { propertyNotificationEvents, bestEffort, propertyCreatedEffects, propertyUpdatedEffects } from './property-effects';
import {propertyChangeSummary,propertyChangesText} from './property-change-summary';
import { prepareLink, stageLinks, validContact, throttleRelationshipAction, connectionAccountMatches, LINK_COLLECTION } from './relationship-links';
import {connectionTime,currentConnectionState} from '@/lib/relationship-link-state';
import {adminOwnerContact,type AdminOwnerContact} from '@/lib/admin-property-intake';
import {activeFurnishedItems,supportsFurnishedChecklist} from '@/lib/property-furnishing';

import { writeEmailOutbox, dispatchEmailOutbox, type TransactionalEmailEvent } from './transactional-email';

const propertyError=(message:string,status:number)=>jsonResponse({success:false,message},status);

const properties = () => getDatabase().collection(COLLECTIONS.properties);
function requirePropertyEditor(user:Awaited<ReturnType<typeof requireUser>>,property:RecordData,allowTenantSubmission=false) {
  if(allowTenantSubmission&&isTenantSubmittedPropertyManager(user,property))return;
  if(property.listingType==='manage'&&user.role!=='admin'&&authorizedOwnerUID(property)!==user.uid)throw new AccessError(403,'Owner access required');
  if(user.role==='agent'&&property.submittedByUID===user.uid)return;
  requireOwnerOrAdmin(user,property);
}
function fromDocument(doc:DocumentSnapshot,defaults=true):RecordData {
  const property={...doc.data(),...model('Property',propertyReadValues(doc.data() || {}))};
  property.id=doc.id;
  if (defaults) {
    if (!property.status) property.status=property.isActive?'active':'inactive';
  }
  return property;
}
export async function getProperty(id:string):Promise<RecordData|null> {
  const doc=await properties().doc(id).get();
  recordRead('property_detail',doc.exists?1:0);
  return doc.exists?fromDocument(doc):null;
}
const listResponse=(rows:RecordData[],extra:RecordData={},cacheControl='private, no-store')=>jsonResponse({success:true,properties:rows.length?rows:null,count:rows.length,...extra},200,cacheControl);
function available(property:RecordData,raw:RecordData) {
  return publicListing({...property,isSold:raw.isSold,isRented:raw.isRented});
}
/** Category filtering uses the existing bounded public cursor scan, including legacy aliases. */
function publicCategories(params:URLSearchParams):string[] {
  const value=params.get('categories')||'';if(!value)return [];
  if(value.length>100||value.split(',').length>3)throw new ApiError(400,'Invalid property categories');
  return [...new Set(value.split(',').map(value=>{const category=parsePropertyCategory(value);if(!category)throw new ApiError(400,'Invalid property category');return category;}))];
}
function matchesPublicCategory(categories:readonly string[],property:RecordData){return !categories.length||categories.includes(parsePropertyCategory(property.propertyCategory)||parsePropertyCategory(property.propertyType)||'');}
const SITE_SETTINGS_TTL_MS=60_000;
let siteSettingsCache:{value:RecordData;expiresAt:number}|null=null;
async function siteSettings():Promise<RecordData|null> {
  if(siteSettingsCache&&siteSettingsCache.expiresAt>Date.now())return siteSettingsCache.value;
  const defaults={quote:'Manage your properties and plan visits with ease',quoteAuthor:'',heroTitle:'Your Smart Hub for Property Management',heroSubtitle:'Manage, list your properties and find your dream houseâ€” all in one platform',announcementText:'',isAnnouncementActive:false,bannerImages:[]};
  try {
    const doc=await getDatabase().collection(COLLECTIONS.siteSettings).doc(SITE_SETTINGS_DOCUMENT).get();
    if (!doc.exists) {siteSettingsCache={value:defaults,expiresAt:Date.now()+SITE_SETTINGS_TTL_MS};return defaults;}
    const data=doc.data() || {};
    const result:RecordData={};
    for (const key of ['quote','quoteAuthor','heroTitle','heroSubtitle','announcementText']) {
      if (data[key]!=null && typeof data[key]!=='string') return null;
      result[key]=data[key]??'';
    }
    if (data.isAnnouncementActive!=null && typeof data.isAnnouncementActive!=='boolean') return null;
    if (data.bannerImages!=null && (!Array.isArray(data.bannerImages)||data.bannerImages.some(v=>typeof v!=='string'))) return null;
    const value={...result,isAnnouncementActive:data.isAnnouncementActive??false,bannerImages:data.bannerImages??[]};
    siteSettingsCache={value,expiresAt:Date.now()+SITE_SETTINGS_TTL_MS};
    return value;
  } catch { return defaults; }
}
export async function listProperties(request:Request) {
  const params=new URL(request.url).searchParams;
  const ownerUID=params.get('ownerUID') || '';
  if (ownerUID) {
    const user=await requireUser(request);
    requireSelfOrAdmin(user,ownerUID);
    const target={...user,uid:ownerUID,role:user.uid===ownerUID?user.role:'individual' as const,token:user.uid===ownerUID?user.token:{...user.token,email:'',email_verified:false}};
    const page=await memberPropertyPage(target,params.get('cursor')||'');
    const tenantRows=page.properties.flatMap(p=>(Array.isArray(p.tenants)?p.tenants:[]).filter((t:RecordData)=>t.isActive===true&&s(t.id)).map((t:RecordData)=>s(t.id)));
    const canonicalTenants=await documentsById(COLLECTIONS.tenants,tenantRows);
const rows = await Promise.all(
  page.properties.map(async p => {
    const connected=await acceptedOwnerConnection(p,ownerUID);
    const role =
      connected || p.ownerUID === ownerUID
        ? 'owner'
        : user.role === 'agent' && p.submittedByUID === ownerUID
          ? 'agent'
          : 'tenant';

    const response = propertyResponse(
      {
        ...propertyReadValues(p),
        ...model('Property', propertyReadValues(p)),
        ...(connected || p.ownerUID === ownerUID
          ? Object.fromEntries(
              ownerReviewFields
                .filter(key => key in p)
                .map(key => [key, p[key]])
            )
          : {}),
        id: p.id,
        status: p.status || (p.isActive ? 'active' : 'inactive')
      },
      'normal',
      role
    );
    if(connected)Object.assign(response,{ownerUID,ownerConnectionStatus:'connected'});

    if (role === 'tenant' && isPropertyTenant(target, p)) {
      Object.assign(response, await connectedOwnerDetails(p));
    }
    if(role==='owner'||role==='tenant'&&isPropertyTenant(target,p)){
      const active=(Array.isArray(p.tenants)?p.tenants:[]).filter((t:RecordData)=>t.isActive===true&&(role==='owner'||t.userUID===ownerUID));
      if(active.length===1){
        const canonical=canonicalTenants.get(s(active[0].id));
        const tenancy=canonical?.propertyId===p.id&&canonical.userUID===active[0].userUID&&canonical.isActive===true?canonical:canonical?null:active[0];
        if(tenancy){
          const terms=rentContract(p,tenancy),start=rentDate(terms.agreementStartDate),end=rentDate(terms.agreementEndDate),today=localRentDate(p);
          const amount=resolveRent(p,start&&start>today?start:today,tenancy).amount;
          response.cardRentTerms={amount,agreementStartDate:start||null,agreementEndDate:end||null};
          if(role==='tenant')response.tenantContractualRent=resolveRent(p,today,tenancy).amount;
        }
      }
    }

    return response;
  })
);
    return listResponse(rows,{ownerUID,nextCursor:page.nextCursor,coverageComplete:page.coverageComplete,legacyCompatibilityScan:true});
  }
  if(params.get('admin')==='true') {
    const user=await requireUser(request);if(user.role!=='admin')throw new AccessError(403,'Administrator access required');
    const {size,cursor}=pageOptions(params);const page=await documentPage(properties(),size,cursor);return listResponse(page.docs.map(doc=>propertyResponse(fromDocument(doc),'normal','admin')),{nextCursor:page.nextCursor,coverageComplete:!page.nextCursor});
  }
  const listingType=params.get('listingType')||'',categories=publicCategories(params);
  if(listingType==='manage')return listResponse([],{listingType});
  let query:Query=properties().where('isActive','==',true).where('moderationStatus','==','approved');
  if(listingType)query=['rent','sell'].includes(listingType)?query.where('listingType','in',listingType==='rent'?['rent','sell_rent']:['sell','sell_rent','pre_leased']):query.where('listingType','==',listingType);
  const {size,cursor}=pageOptions(params);
  const [page,settings]=await Promise.all([documentPage(query,size,cursor),cursor?Promise.resolve(null):siteSettings()]);
  const rows=page.docs.map(doc=>({property:fromDocument(doc),raw:doc.data()}));
  const filtered=rows.filter(row=>matchesPublicCategory(categories,row.raw)&&available(row.property,row.raw)&&!(listingType==='rent'&&row.property.rentalStatus==='rented')&&(!listingType||row.property.listingType===listingType||listingType==='sell'&&row.property.listingType==='pre_leased'||row.property.listingType==='sell_rent'&&['rent','sell'].includes(listingType))).map(row=>publicPropertyResponse(listingType&&row.property.listingType==='sell_rent'?{...row.property,listingType}:row.property));
  return listResponse(filtered,{...(settings||{}),...(listingType?{listingType}:{}),nextCursor:page.nextCursor,coverageComplete:!page.nextCursor,candidatesInspected:page.examined});
}
export async function searchProperties(request:Request) {
  const params=new URL(request.url).searchParams;
  const term=params.get('q')||'';
  const listingType=params.get('listingType')||'',categories=publicCategories(params);
  if(listingType==='manage')return listResponse([],{listingType});
  const projectCondition=params.get('projectCondition')||'';
  const requestedBhk=(params.get('bhk')||'').split(',').map(v=>v.trim()).filter(Boolean);
  if(requestedBhk.some(v=>!validBhk(v)))throw new ApiError(400,'Choose a valid BHK configuration');
  const bhk=categories.length===1&&categories[0]==='residential'?serializeBhkSelections(parseBhkSelections(requestedBhk)):'';
  const requestedStructures = (params.get('structure') || '').split(',').map(v=>v.trim()).filter(Boolean);

const structureCategory =
  categories.length === 1
    ? parsePropertyCategory(categories[0])
    : null;

const resolvedStructures = requestedStructures.map(token =>
  structureCategory === 'commercial' ||
  structureCategory === 'industrial'
    ? PROPERTY_STRUCTURES[structureCategory].find(
        option =>
          option.toLowerCase() === token.toLowerCase()
      ) || ''
    : ''
);

if (resolvedStructures.some(value => !value)) {
  throw new ApiError(
    400,
    'Choose a valid property structure'
  );
}
const structures = structureCategory === 'commercial' || structureCategory === 'industrial'
  ? PROPERTY_STRUCTURES[structureCategory].filter(option => resolvedStructures.includes(option))
  : [];
  let query:Query=properties().where('isActive','==',true).where('moderationStatus','==','approved');
  if(listingType)query=['rent','sell'].includes(listingType)?query.where('listingType','in',listingType==='rent'?['rent','sell_rent']:['sell','sell_rent','pre_leased']):query.where('listingType','==',listingType);
  if (projectCondition&&projectCondition!=='Preleased') query=query.where('projectCondition','==',projectCondition);
  const {size,cursor}=pageOptions(params);
  const search=term.trim().toLowerCase();
  const matches=({property,raw}:{property:RecordData;raw:RecordData})=>{
    if(!matchesBhk(raw,bhk))return false;
    if(!matchesPublicCategory(categories,raw))return false;
    if (
  structures.length &&
  !structures.some(
    option =>
      s(raw.structure).trim().toLowerCase() ===
      option.toLowerCase()
  )
) {
  return false;
}
    if(projectCondition==='Preleased'&&property.listingType!=='pre_leased'&&property.projectCondition!=='Preleased')return false;
    if (!available(property,raw)||listingType==='rent'&&property.rentalStatus==='rented'||listingType&&property.listingType!==listingType&&!(listingType==='sell'&&property.listingType==='pre_leased')&&!(property.listingType==='sell_rent'&&['rent','sell'].includes(listingType))) return false;
    if (!term) return true;
    const publicSearch={...publicPropertyLocation(property),title:publicPropertyTitle(property),propertyType:property.propertyType,configuration:property.configuration};
    return Object.values(publicSearch).some(value=>!!s(value)&&s(value).toLowerCase().includes(search)) || ['bhk','rk'].some(tag=>search.includes(tag)&&s(property.configuration).toLowerCase().includes(tag));
  };
  // BHK is evaluated against canonical and legacy records before filling a result
  // page. Bounded scanning retains an exact continuation ID, never a page-local filter.
  let page:{docs:DocumentSnapshot[];nextCursor:string|null;examined:number};
  if (bhk || structures.length) {
    const docs:DocumentSnapshot[]=[];let next:string|null=cursor,examined=0;
    do{const batch=await documentPage(query,Math.min(50,500-examined),next||'');examined+=batch.examined;
      next=batch.nextCursor;
      for(let index=0;index<batch.docs.length;index++){const doc=batch.docs[index];if(matches({property:fromDocument(doc,false),raw:doc.data()!}))docs.push(doc);if(docs.length===size){next=index<batch.docs.length-1||batch.nextCursor?doc.id:null;break;}}
    }while(next&&docs.length<size&&examined<500);
    page={docs,nextCursor:next,examined};
  }else page=await documentPage(query,size,cursor);
  const filtered=page.docs.map(doc=>({property:fromDocument(doc,false),raw:doc.data()!})).filter(matches).map(row=>publicPropertyResponse(listingType&&row.property.listingType==='sell_rent'?{...row.property,listingType}:row.property));
  return listResponse(filtered,{query:term,...(listingType?{listingType}:{}),nextCursor:page.nextCursor,coverageComplete:!page.nextCursor,candidatesInspected:page.examined,searchMode:'bounded-substring'});
}
export async function listTenantProperties(request:Request) {
  const params=new URL(request.url).searchParams;
  const tenantUID=params.get('tenantUID')||'';
  const headerUID=request.headers.get('X-User-ID')||'';
  const email=params.get('userEmail')||'';
  if (!tenantUID&&!headerUID&&!email) return propertyError('tenantUID, X-User-ID header, or userEmail parameter is required',400);
  const user=await requireUser(request);
  const uid=tenantUID||headerUID;
  if (uid) requireSelfOrAdmin(user,uid);
  const effectiveEmail=tenantUID?email:headerUID?'':email;
  if (effectiveEmail && user.role!=='admin' && (user.token.email_verified!==true || user.token.email?.toLowerCase()!==effectiveEmail.toLowerCase())) throw new AccessError(403,'Access denied');
  const target={...user,uid:uid||(user.role==='admin'?'':user.uid),token:{...user.token,email:effectiveEmail,email_verified:!!effectiveEmail}};
  const page=await memberPropertyPage(target,params.get('cursor')||'',false);
  const rows=await Promise.all(page.properties.map(async p=>{
    const response=propertyResponse({...propertyReadValues(p),...model('Property',propertyReadValues(p)),id:p.id,status:p.status||(p.isActive?'active':'inactive')},'normal','tenant');
    Object.assign(response,await connectedOwnerDetails(p));return response;
  }));
  return listResponse(rows,{nextCursor:page.nextCursor,coverageComplete:page.coverageComplete,legacyCompatibilityScan:true});
}
/** Resolve accepted Owner contact for authorized property readers only. */
async function connectedOwnerDetails(
  property: RecordData
): Promise<RecordData> {
  if (
    property.createdAs !== 'tenant' ||
    property.ownerUID ||
    !property.id
  ) return {};
  const unavailable={ownerName:'',ownerEmail:'',ownerPhone:''};

  const rows = await getDatabase()
    .collection(LINK_COLLECTION)
    .where('propertyId', '==', s(property.id))
    .where('relationship', '==', 'owner')
    .limit(51)
    .get();

  if (rows.docs.length > 50) return unavailable;

  const accepted = rows.docs
    .map(doc => doc.data())
    .filter(claim =>
      claim.createdByUID === property.submittedByUID &&
      claim.candidateUID &&
      claim.candidateUID === claim.confirmedByUID &&
      ['linked', 'pending_admin_verification']
        .includes(currentConnectionState(claim)) &&
      (
        !property.connectedOwnerUID ||
        claim.candidateUID === property.connectedOwnerUID
      )
    );

  if (accepted.length !== 1) return unavailable;

  const claim = accepted[0];
  const uid = s(claim.candidateUID);

  const profile = await getDatabase()
    .collection(COLLECTIONS.users)
    .doc(uid)
    .get();

  if (
    !profile.exists ||
    profile.data()?.isActive === false
  ) return unavailable;

  try {
    const account = await getFirebaseAdminAuth().getUser(uid);

    if (!connectionAccountMatches(claim, account)) {
      return unavailable;
    }

    return {
      ...unavailable,
      ownerName:
        s(profile.data()?.name) ||
        s(account.displayName),
      ownerEmail: s(account.email),
      ownerPhone: s(account.phoneNumber) || s(profile.data()?.phoneNumber) || s(profile.data()?.phone),
      ownerConnectionStatus: 'connected'
    };
  } catch {
    return unavailable;
  }
}
async function adminRelationshipDetails(property:RecordData,id:string,tenancies:FirebaseFirestore.QueryDocumentSnapshot[],invitations:FirebaseFirestore.QueryDocumentSnapshot[]):Promise<RecordData>{
  const links:RecordData[]=invitations.map(doc=>({...doc.data(),id:doc.id}));
  const ownerLinks=links.filter(link=>link.relationship==='owner'&&link.propertyId===id&&link.createdByUID===property.submittedByUID);
  const linked=ownerLinks.filter(link=>currentConnectionState(link)==='linked');
  const accepted=property.createdAs==='tenant'&&linked.length===1&&linked[0].candidateUID===linked[0].confirmedByUID&&linked[0].candidateUID===property.connectedOwnerUID&&authorizedOwnerUID(property)===property.connectedOwnerUID;
  const latest=ownerLinks.toSorted((a,b)=>(connectionTime(b.updatedAt||b.createdAt)||0)-(connectionTime(a.updatedAt||a.createdAt)||0))[0];
  const ownerConnectionStatus=property.createdAs!=='tenant'?'':accepted?'Accepted':latest?.status==='revoked'||latest?.revokedAt?'Revoked':latest&&currentConnectionState(latest)==='rejected'?'Rejected':latest&&currentConnectionState(latest)==='expired'?'Expired':latest?'Awaiting Owner Response':'Not requested';
  if(tenancies.length>50||invitations.length>100)return {adminOccupancy:'Unknown',adminTenants:[],adminOwnerConnectionStatus:ownerConnectionStatus};
  const embedded=Array.isArray(property.tenants)?property.tenants:[];
  const eligible=tenancies.filter(doc=>{const t=doc.data(),selfSubmitted=property.createdAs==='tenant'&&t.userUID===property.submittedByUID;
    if(t.propertyId!==id||t.isActive!==true||!s(t.userUID)||t.linkConfirmationRequired!==false&&!(selfSubmitted&&t.linkConfirmationRequired!==true)||['pending','invited','requested','rejected','unconfirmed','terminated','expired','cancelled','revoked'].includes(s(t.status))||['terminated','expired','cancelled','revoked'].includes(s(t.agreementStatus)))return false;
    if(property.ownerUID?t.ownerUID!==property.ownerUID:!selfSubmitted)return false;
    const row=embedded.find((entry:RecordData)=>entry.id===doc.id);
    return !row||row.userUID===t.userUID&&row.isActive!==false&&row.linkConfirmationRequired!==true;
  });
  const adminTenants=await Promise.all(eligible.map(async doc=>{const t=doc.data(),uid=s(t.userUID),row=embedded.find((entry:RecordData)=>entry.id===doc.id)||{};
    const profile=await getDatabase().collection(COLLECTIONS.users).doc(uid).get();let account:Awaited<ReturnType<ReturnType<typeof getFirebaseAdminAuth>['getUser']>>|null=null;
    try{account=await getFirebaseAdminAuth().getUser(uid);}catch{/* Keep missing account details unavailable. */}
    const active=profile.exists&&profile.data()?.isActive!==false&&account&&!account.disabled;
    const recordedPhone=s(t.phoneE164)||s(t.phoneNumber)||s(t.phone)||s(row.phoneE164)||s(row.phoneNumber)||s(row.phone);
    return {id:doc.id,userUID:uid,isActive:true,linkConfirmationRequired:false,name:active?s(profile.data()?.name)||s(account.displayName)||s(t.name)||[s(t.firstName),s(t.lastName)].filter(Boolean).join(' '):s(t.name)||[s(t.firstName),s(t.lastName)].filter(Boolean).join(' '),email:active&&account.emailVerified?s(account.email):'',phone:active?s(account.phoneNumber)||s(profile.data()?.phoneNumber)||s(profile.data()?.phone)||recordedPhone:recordedPhone,monthlyRent:s(t.monthlyRent||row.monthlyRent),leaseStartDate:s(t.leaseStartDate||row.leaseStartDate),leaseEndDate:s(t.leaseEndDate||row.leaseEndDate),paymentDueDate:s(t.paymentDueDate||row.paymentDueDate)};
  }));
  const vacant=!eligible.length&&!tenancies.some(doc=>doc.data().isActive===true)&&!embedded.some((row:RecordData)=>row.isActive===true)&&property.rentalStatus==='available'&&property.isActive===true&&property.status!=='inactive';
  return {adminOccupancy:eligible.length?'Occupied / Rented':vacant?'Vacant':'Unknown',adminTenants,adminOwnerConnectionStatus:ownerConnectionStatus};
}
export async function readProperty(request:Request,id:string) {
  const property=await getProperty(id);
  if(!property)return propertyError('Property not found',404);
  if(request.headers.has('authorization')) {
    const user=await requireUser(request);
    if(await acceptedOwnerConnection({...property,id},user.uid))return jsonResponse({success:true,property:{...propertyResponse(property,'normal','owner'),...await connectedOwnerDetails({...property,id}),ownerUID:user.uid,ownerConnectionStatus:'connected'}});
    const tenants=Array.isArray(property.tenants)?property.tenants:[];
    const relationships={ownerUID:s(property.ownerUID),tenants:(tenants.length?tenants:[{email:s(property.tenantEmail),isActive:property.rentalStatus==='rented'}]) as Parameters<typeof isPropertyTenant>[1]['tenants']};
    const role=user.role==='admin'?'admin':user.uid===authorizedOwnerUID(property)?'owner':user.role==='agent'&&user.uid===property.submittedByUID?'agent':isPropertyTenant(user,relationships)?'tenant':'';
    if(property.listingType==='manage'&&!['owner','admin'].includes(role))throw new AccessError(403,'Owner access required');
    if(role){const response=propertyResponse(property,'normal',role);if(['tenant','admin'].includes(role))Object.assign(response,await connectedOwnerDetails(property));if(['owner','admin'].includes(role)){const records=await getDatabase().collection(COLLECTIONS.tenants).where('propertyId','==',id).limit(51).get();response.hasActiveTenancy=records.docs.length>50||propertyHasActiveTenancy(property,records.docs.map(d=>d.data()));const invitations=await getDatabase().collection('relationship_links').where('propertyId','==',id).limit(101).get();response.tenantIntakeBlocked=tenantIntakeBlocked(property,records.docs.map(d=>d.data()),invitations.docs.map(d=>d.data()));if(role==='admin')Object.assign(response,await adminRelationshipDetails(property,id,records.docs,invitations.docs));}return jsonResponse({success:true,property:response});}
  }
  if(!available(property,property))return propertyError('Property not found',404);
  return jsonResponse({success:true,property:publicPropertyResponse(property)});
}
const addressFields=['structuredAddress','addressVersion','city','state','zipCode'];
const addressInputFields=['structuredAddress','location','address','unitNumber','buildingName','city','state','zipCode'];
const additiveFields=[...purposeFields,'propertyCategory','buildingName','plotArea','areaUnit','carpetAreaUnit','constructedAreaUnit','plotAreaUnit','expectedRent','structure'];
function validateProperty(input:RecordData,previous?:RecordData) {
  validatePropertyRentSchedule(input,previous);
  validatePropertyMoney(input,previous);
  for(const key of Object.keys(input))if(key.includes('.')||key.includes('/')||key.startsWith('__'))throw new Error('Invalid property field');
  for(const key of additiveFields)if(!purposeFields.includes(key as typeof purposeFields[number])&&key in input&&typeof input[key]!=='string')throw new Error('Invalid property field');
  for(const [key,values] of Object.entries({listingType:['rent','sell','sell_rent','pre_leased','manage'],rentalStatus:['available','rented'],status:['active','inactive'],maintenanceToBePaidBy:['owner','tenant','shared'],propertyCategory:['residential','commercial','industrial']}))if(input[key]) {const normalized=s(input[key]).toLowerCase();if(!values.includes(normalized))throw new Error(`Invalid ${key}`);input[key]=normalized;}
  for(const key of ['isActive','isSold','isRented'])if(key in input&&typeof input[key]!=='boolean')throw new Error(`Invalid ${key}`);
  if(input.paymentDueDate&&(!/^\d{1,2}$/.test(s(input.paymentDueDate))||Number(input.paymentDueDate)<1||Number(input.paymentDueDate)>31))throw new Error('Invalid payment due day');
  if(input.nextAgreementDraft!==undefined&&input.nextAgreementDraft!==null){const error=validateNextAgreementDraft(input.nextAgreementDraft,s(input.agreementEndDate));if(error)throw new Error(error);}
  if(Array.isArray(input.tenants)&&input.tenants.length>50)throw new Error('At most 50 tenant relationships per property');
}
async function generateID() {
  for(let attempt=0;attempt<10;attempt++) {
    const id=Array.from({length:4},()=>String.fromCharCode(65+randomInt(26))).join('')+Array.from({length:4},()=>randomInt(10)).join('');
    if (!(await properties().doc(id).get()).exists) return id;
  }
  return properties().doc().id;
}
export async function createProperty(request:Request) {
  try{return await createPropertyRecord(request);}
  catch(error){
    if(error instanceof ApiError||error instanceof AccessError)throw error;
    const reference=randomUUID(),code=typeof error==='object'&&error!==null&&'code' in error?String(error.code):'unknown';
    const category=/^(auth\/[a-z-]+|[a-z-]+|\d{1,2})$/.test(code)?code:'unknown';
    // Stack frames identify the source without logging exception messages,
    // payloads, recipient addresses or credential details.
    const frames=error instanceof Error?error.stack?.split('\n').slice(1,5).map(line=>line.replace(/\?.*?(?=[:)])/g,'')):[];
    console.error(`property_creation_failed ${JSON.stringify({reference,code:category,frames})}`);
    const reason=['7','permission-denied','auth/insufficient-permission'].includes(code)?'Property persistence or account lookup was denied. Server permissions need attention.':
      ['14','unavailable','4','deadline-exceeded'].includes(code)?'The property database is unavailable. Please retry.':'Property could not be saved. Please share this reference with support.';
    return jsonResponse({success:false,message:`${reason} Reference: ${reference}`,code:'PROPERTY_CREATION_FAILED',reference},503);
  }
}
export async function createAdminProperty(request:Request){const user=await requireUser(request);if(user.role!=='admin')throw new AccessError(403,'Administrator access required');await throttleRelationshipAction(user.uid,'admin-create',5);return createPropertyRecord(request,true);}
async function createPropertyRecord(request:Request,adminIntake=false) {
  const user=await requireUser(request);
  let req:RecordData;
  let submissionFingerprint='';
  let nominatedOwner:AdminOwnerContact|undefined;
  let body:unknown;
  try {body=await readObject(request,20<<20);}catch {return propertyError('Invalid JSON request body',400);}
  try {
    if (body!==null&&!isRecord(body)) throw new Error('invalid request object');
    const raw=normalizePurpose((body||{}) as RecordData);
    if(adminIntake){
      nominatedOwner=adminOwnerContact((body as RecordData).adminOwner);
      const rental=(body as RecordData).adminRental;
      if(!isRecord(rental)||!['available','rented'].includes(s(rental.rentalStatus)))throw Error('Select whether the property is rented');
      const fields=['tenantFirstName','tenantLastName','tenantEmail','mobileNumber','tenantAlternatePhone','tenantEmergencyContact','tenantPreviousAddress','tenantEmploymentStatus','tenantEmployer','tenantMonthlyIncome','tenantIsMarried','tenantSpouse','monthlyRent','securityDeposit','paymentDueDate','agreementPeriod','agreementStartDate','agreementEndDate','noticePeriod','lockInPeriod','escalationPercentage','escalationAmount','rentSchedule','maintenanceToBePaidBy'];
      if(Object.keys(rental).some(key=>key!=='rentalStatus'&&!fields.includes(key)))throw Error('Invalid rental information');
      if(rental.rentalStatus==='rented'){
        Object.assign(raw,Object.fromEntries(fields.filter(key=>key in rental).map(key=>[key,rental[key]])));
        const email=normalizeEmailAddress(raw.tenantEmail);
        if(!email||email===nominatedOwner.email||!s(raw.tenantFirstName).trim())throw Error('A separate tenant name and valid email are required');
        if(!s(raw.agreementPeriod)||!s(raw.monthlyRent)||Number(raw.monthlyRent)<=0||!s(raw.paymentDueDate)||!s(raw.agreementStartDate)||!s(raw.agreementEndDate))throw Error('Complete rental and agreement fields');
        raw.tenantEmail=email;
      }
      raw.rentalStatus=rental.rentalStatus;raw.ownerUID=user.uid;delete raw.createdAs;
    }
    if('addressVersion' in raw || 'expectedAddressVersion' in raw)throw new Error('Address version is server controlled on creation');
    if('structuredAddress' in raw)Object.assign(raw,resolvePropertyAddress(raw.structuredAddress),{addressVersion:1});
    if(Array.isArray(raw.tenants)&&raw.tenants.some(t=>isRecord(t)&&Object.keys(t).some(key=>['agreementinventory','inventoryhistory'].includes(key.toLowerCase()))))throw new Error('Inventory snapshots are server controlled');
    if(raw.listingType==='pre_leased'&&raw.createdAs==='tenant')throw new Error('Pre-leased sales must be submitted by an owner or authorized agent');
    if(raw.listingType==='manage' && (user.role==='agent'||raw.createdAs==='tenant'))throw new Error('Only owners and administrators may register management properties');
    if(Object.keys(raw).some(key=>key.startsWith('moderation')))throw new Error('Moderation fields are server controlled');
    if(raw.nextAgreementDraft!==undefined&&raw.nextAgreementDraft!==null)raw.nextAgreementDraft=normalizeNextAgreementDraft(raw.nextAgreementDraft,s(raw.agreementEndDate));
    raw.furnishedChecklist=activeFurnishedItems(raw.furnishedChecklist,raw.unitCondition,raw.structure);
    validateProperty(raw);
    const category=parsePropertyCategory(raw.propertyType);
    if(!category)throw new Error('Select a valid residential, commercial or industrial property category');
    if(raw.propertyCategory&&raw.propertyCategory!==category)throw new Error('Property category must match property type');
    raw.propertyType=category;raw.propertyCategory=category;
    if(s(raw.structure).trim()){
      const structure=[...PROPERTY_STRUCTURES[category],...LEGACY_PROPERTY_STRUCTURES[category]].find(option=>option.toLowerCase()===s(raw.structure).trim().toLowerCase());
      if(!structure)throw new Error('Property type / Structure does not match the selected category');
      raw.structure=structure;
    }
    if(category==='residential'&&!structureUsesPlotArea(raw.structure)&&!PROPERTY_CONFIGURATIONS.includes(s(raw.configuration) as typeof PROPERTY_CONFIGURATIONS[number]))throw new Error('Select a valid residential BHK layout');
    const unitValues=['sq ft','sq m','sq yd','acre','hectare'];
    for(const key of ['areaUnit','carpetAreaUnit','constructedAreaUnit','plotAreaUnit'])if(raw[key]&&!unitValues.includes(s(raw[key]).toLowerCase()))throw new Error(`Invalid ${key}`);
    for(const [record,key] of [[raw,'tenantEmail'],[isRecord(raw.reportedOwner)?raw.reportedOwner:{},'email']] as const) {
      if(record[key]!==undefined&&record[key]!=='') {const email=normalizeEmailAddress(record[key]);if(!email){const field=key==='tenantEmail'?'tenantEmail':'reportedOwner.email';const message=key==='tenantEmail'?'Enter a valid tenant email address':'Enter a valid owner email address';return jsonResponse({success:false,message,fieldErrors:{[field]:message}},400);}record[key]=email;}
    }
    const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):isRecord(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
    submissionFingerprint=createHash('sha256').update(JSON.stringify([user.uid,canonical(raw)])).digest('hex');
    if(raw.createdAs!==undefined&&!['owner','tenant'].includes(s(raw.createdAs)))throw new Error('Invalid property relationship');
    req={...model('CreatePropertyRequest',raw,true),...Object.fromEntries([...additiveFields,...addressFields].filter(key=>key in raw).map(key=>[key,raw[key]])),...(raw.nextAgreementDraft!==undefined?{nextAgreementDraft:raw.nextAgreementDraft}:{}),...(typeof raw.agentOwnerEmail==='string'?{agentOwnerEmail:raw.agentOwnerEmail.trim().toLowerCase()}:{})};
    if(!s(req.buildingName).trim()&&s(req.propertyTitle).trim())req.buildingName=req.propertyTitle;
    if(raw.createdAs==='tenant') {
      const details=raw.reportedOwner;
      if(!isRecord(details))throw new Error('Owner details are required');
      const keys=['companyName','personName','phone','alternatePhone','email','workingProfile'];
      if(Object.keys(details).some(key=>!keys.includes(key))||Object.values(details).some(value=>typeof value!=='string'||value.length>500))throw new Error('Invalid owner details');
      if(!s(details.personName).trim()&&!s(details.companyName).trim()||!s(details.phone).trim())throw new Error('Owner name and contact number are required');
      if(details.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s(details.email)))throw new Error('Invalid owner email');
      req.createdAs='tenant';req.reportedOwner={...details,phoneE164:validContact(details.phone)};
    }
  } catch(error) { return propertyError(`Invalid property data: ${error instanceof Error?error.message:'invalid request'}`,400); }
  const tenantCreated=req.createdAs==='tenant';
  if(!adminIntake&&user.role==='admin'&&s(req.ownerUID)!==user.uid)return propertyError('Use the unified administrator property form for nominated owners',400);
  req.furnishedChecklist=activeFurnishedItems(req.furnishedChecklist,req.unitCondition,req.structure);
  if(user.role==='agent'&&!tenantCreated) {
    if(!req.agentOwnerEmail||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s(req.agentOwnerEmail)))return propertyError('A registered legal owner email is required for agent listings',400);
    try {const account=await getFirebaseAdminAuth().getUserByEmail(s(req.agentOwnerEmail));if(account.disabled||account.emailVerified===false||account.uid===user.uid)return propertyError('Legal owner must be a separate active, verified account',400);req.ownerUID=account.uid;}
    catch(error){if((error as {code?:string}).code==='auth/user-not-found')return propertyError('Registered legal owner account not found',400);throw error;}
  }
  if(tenantCreated) {
    if(!s(req.monthlyRent).trim()||!Number.isFinite(Number(req.monthlyRent))||Number(req.monthlyRent)<=0||!req.paymentDueDate||!req.agreementPeriod)return propertyError('Rent, payment due day and agreement period are required',400);
    const dates=[s(req.agreementStartDate),s(req.agreementEndDate)];
    if(dates.some(value=>!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value)))||dates[1]<dates[0])return propertyError('Valid agreement start and end dates are required',400);
  }
  if(adminIntake&&nominatedOwner?.selectedUID){const claim=await prepareLink('owner','candidate',nominatedOwner.phone,user.uid,'','',nominatedOwner.email);if(claim.candidateUID!==nominatedOwner.selectedUID)throw new ApiError(409,'Selected owner must match the current verified account email');}
  if(adminIntake&&isRecord(body)&&isRecord(body.adminRental)&&body.adminRental.tenantAlternatePhone)req.tenantAlternatePhone=validContact(body.adminRental.tenantAlternatePhone);
  if(!tenantCreated&&req.rentalStatus==='rented')validContact(req.mobileNumber);
  if (!req.propertyTitle||!req.propertyType||!req.location||(!tenantCreated&&!req.ownerUID)) return propertyError('Missing required fields: propertyTitle, propertyType, location, ownerUID',400);
  if(!tenantCreated&&user.role!=='agent')requireSelfOrAdmin(user,s(req.ownerUID));
  if(req.listingType==='pre_leased'&&user.role!=='admin'&&user.uid!==req.ownerUID)return propertyError('Only the owner or an administrator may register existing tenant details',403);
  const owner=await getUser(tenantCreated?user.uid:s(req.ownerUID));
  if (!owner||owner.isActive===false) return propertyError('Owner must have an active profile',400);
  if(!tenantCreated&&user.role==='admin'&&user.uid!==s(req.ownerUID)){
    try{const account=await getFirebaseAdminAuth().getUser(s(req.ownerUID));if(account.disabled||account.emailVerified===false)return propertyError('Owner account must be active and verified',400);}
    catch(error){if((error as {code?:string}).code==='auth/user-not-found')return propertyError('Owner account does not exist',400);throw error;}
  }
  const submissionRef=getDatabase().collection('property_submissions').doc(submissionFingerprint);
  const previous=await submissionRef.get();
  if(previous.exists) {
    const saved=await getProperty(s(previous.data()?.propertyId));
    if(!saved)throw new ApiError(409,'Submission already processed; contact support');
    return jsonResponse({success:true,message:'Property already submitted',property:propertyResponse(saved,'create',tenantCreated?'tenant':'owner')});
  }
  const id=await generateID();
  const property=model('Property',{});
  for(const key of [...additiveFields,...addressFields])if(key in req)property[key]=req[key];
  if(req.nextAgreementDraft)property.nextAgreementDraft=req.nextAgreementDraft;
  for(const [to,from] of projections.request) property[to]=req[from];
  property.rentSchedule=req.rentSchedule;
  property.internalImages=await uploadPropertyImages((req.internalImages as string[]|null)||[],id,user,true);
  Object.assign(property,{id,title:req.propertyTitle,address:req.location,tenantName:`${s(req.tenantFirstName)} ${s(req.tenantLastName)}`,images:await uploadPropertyImages((req.images as string[]|null)||[],id,user,adminIntake||tenantCreated||req.listingType==='manage'),ownerUID:req.ownerUID,ownerName:owner.name,ownerEmail:owner.email,ownerPhone:owner.phoneNumber,ownerRole:owner.role,status:'active',isActive:true});
  if(adminIntake&&nominatedOwner)Object.assign(property,{createdAs:'admin',adminIntake:true,createdByUID:user.uid,submittedByUID:user.uid,ownershipVerification:'pending',reportedOwner:nominatedOwner,ownerUID:'',ownerName:'',ownerEmail:'',ownerPhone:'',ownerRole:'',relationshipHistory:[{action:'admin_property_created',actorUID:user.uid,at:new Date()}]});
  if(tenantCreated) {
    Object.assign(property,{createdAs:'tenant',submittedByUID:user.uid,ownershipVerification:'pending',reportedOwner:req.reportedOwner,ownerUID:'',ownerName:'',ownerEmail:'',ownerPhone:'',ownerRole:'',listingType:'rent',rentalStatus:'rented',isSold:false});
    req.rentalStatus='rented';req.isSold=false;req.tenantEmail=user.token.email||'';
    property.tenantEmail=req.tenantEmail;
  }
  const now=new Date();
  if(req.rentalStatus==='rented') {
    let first=s(req.tenantFirstName),last=s(req.tenantLastName);
    if(!first&&!last&&req.tenantName) { const parts=s(req.tenantName).split(' '); first=parts[0];last=parts.slice(1).join(' '); }
    const tenant=model('TenantInfo',{firstName:first,lastName:last,email:req.tenantEmail,phone:req.mobileNumber,paymentDueDate:req.paymentDueDate,monthlyRent:req.monthlyRent,securityDeposit:req.securityDeposit,escalationPercentage:req.escalationPercentage,escalationAmount:req.escalationAmount,leaseStartDate:req.agreementStartDate,leaseEndDate:req.agreementEndDate,noticePeriod:req.noticePeriod,emergencyContact:req.tenantEmergencyContact,previousAddress:req.tenantPreviousAddress,employmentStatus:req.tenantEmploymentStatus,employer:req.tenantEmployer,monthlyIncome:req.tenantMonthlyIncome,isMarried:req.tenantIsMarried,spouse:req.tenantSpouse,rentSchedule:req.rentSchedule,isActive:true,createdAt:now.toISOString().slice(0,19)+'Z',updatedAt:now.toISOString().slice(0,19)+'Z'});
    if(tenantCreated){tenant.userUID=user.uid;tenant.email=user.token.email||'';}
    else Object.assign(tenant,{userUID:'',phoneE164:validContact(req.mobileNumber),linkConfirmationRequired:true});
    if(adminIntake&&req.tenantAlternatePhone)tenant.alternatePhone=req.tenantAlternatePhone;
    property.tenants=[tenant];
  }
  if(req.isSold) property.buyers=[model('BuyerInfo',{id:`buyer_${BigInt(now.getTime())*1000000n}`,firstName:req.buyerFirstName,lastName:req.buyerLastName,phone:req.buyerPhone,isActive:true,createdAt:now,updatedAt:now})];
  property.createdAt=now;property.updatedAt=now;
  if(!tenantCreated&&user.role==='admin'&&user.uid!==s(req.ownerUID))Object.assign(property,{createdByUID:user.uid,adminCreatedForUID:s(req.ownerUID),relationshipHistory:[{action:'property_created_for_user',actorUID:user.uid,userUID:s(req.ownerUID),relationship:'owner',propertyId:id,at:now}]});
  if(!tenantCreated&&user.role==='agent')Object.assign(property,{submittedByUID:user.uid,submittingAgentUID:user.uid,submittingAgentName:s((await getUser(user.uid))?.name)});
  Object.assign(property,tenantCreated?{moderationStatus:'private_management',moderationRevision:0,moderationHistory:[]}:{moderationStatus:'pending_review',moderationRevision:1,moderationSubmittedAt:now,moderationHistory:[{action:'submitted',actorUID:user.uid,at:now,revision:1}]});
  // Atomic create avoids overwriting a property on a race or infrastructure failure.
  const data={...storeModel('Property',property),...Object.fromEntries([...additiveFields,...addressFields].filter(key=>key in property).map(key=>[key,property[key]]))};
  if(property.nextAgreementDraft)data.nextAgreementDraft=property.nextAgreementDraft;
  if(tenantCreated||adminIntake)for(const key of ['createdAs','submittedByUID','ownershipVerification','reportedOwner'])data[key]=property[key];
  if(adminIntake)data.adminIntake=true;
  for(const key of ['createdByUID','adminCreatedForUID','relationshipHistory','submittedByUID','submittingAgentUID','submittingAgentName'])if(key in property)data[key]=property[key];
  for(const key of moderationFields)if(key in property)data[key]=property[key];
  const notificationSubmitter=user.role==='agent'?(await getUser(user.uid)||owner):owner;
  const events=tenantCreated?[]:propertyNotificationEvents(property,notificationSubmitter);
  const created=await writeProperty(id,data,user,true,{ref:submissionRef,events});
  if(!created){const receipt=await submissionRef.get(),saved=await getProperty(s(receipt.data()?.propertyId));return jsonResponse({success:true,message:'Property already submitted',property:propertyResponse(saved!,'create',tenantCreated?'tenant':'owner')});}
  property.tenants=data.tenants;
  dispatchEmailOutbox(events);
  await propertyCreatedEffects(property);
  return jsonResponse({success:true,message:'Property created successfully',property:propertyResponse(property,'create',tenantCreated?'tenant':'owner')});
}
function validateCategoryEdit(updates:RecordData,previous:RecordData){
 const changed=['propertyCategory','propertyType','structure'].some(key=>key in updates&&JSON.stringify(updates[key])!==JSON.stringify(previous[key]));if(!changed)return;
 const category=parsePropertyCategory(updates.propertyCategory??updates.propertyType??previous.propertyCategory??previous.propertyType);
 const other=parsePropertyCategory(updates.propertyType??previous.propertyType??updates.propertyCategory??previous.propertyCategory);
 if(!category||!other||category!==other||!validPropertyStructure(category,updates.structure??previous.structure))throw new ApiError(400,'Select a property type valid for the selected category.');
}
export async function updateProperty(request:Request,id:string) {
  const user=await requireUser(request);
  let req:RecordData;
  try { const body:unknown=await readObject(request,20<<20); if(body!==null&&!isRecord(body)) throw new Error(); req=(body||{}) as RecordData; } catch { return propertyError('Invalid JSON',400); }
  const existing=await getProperty(id);
  if(!existing) return propertyError('Property not found',404);
  requirePropertyEditor(user,existing,true);
  const tenantSubmissionEdit=isTenantSubmittedPropertyManager(user,existing)&&user.uid!==authorizedOwnerUID(existing)&&user.role!=='admin';
  if(tenantSubmissionEdit){
    const allowed=new Set(['title','buildingName','propertyType','propertyCategory','structure','configuration','unitNumber','floor','location','address','structuredAddress','expectedAddressVersion','carpetArea','constructedArea','plotArea','areaUnit','carpetAreaUnit','constructedAreaUnit','plotAreaUnit','unitCondition','furnishedChecklist','images','internalImages','specificComments','description','amenities','possessionDate','expectedRentTermsVersion','status','isActive']);
    if(Object.keys(req).some(key=>!allowed.has(key)))return propertyError('Only your submitted property details or archive status can be changed',403);
    if(('status' in req||'isActive' in req)&&Object.keys(req).some(key=>!['status','isActive'].includes(key)))return propertyError('Archive the property separately from detail edits',400);
  }
  if(changedTenancyField(req,existing)){const records=await getDatabase().collection(COLLECTIONS.tenants).where('propertyId','==',id).limit(51).get();if(records.docs.length>50||propertyHasActiveTenancy(existing,records.docs.map(d=>d.data())))throw new ApiError(409,ACTIVE_TENANCY_EDIT_NOTICE);}
  validateCategoryEdit(req,existing);
  guardRentFields(req,existing);const expectedRentVersion=req.expectedRentTermsVersion??Number(existing.rentTermsVersion||0);delete req.expectedRentTermsVersion;for(const key of rentProtectedFields)delete req[key];
  if(!Number.isInteger(expectedRentVersion))return propertyError('Invalid rental terms version',400);
  if(user.role!=='admin'&&user.uid!==authorizedOwnerUID(existing)&&isRecord(req.preLeased)&&'existingTenant' in req.preLeased)return propertyError('Only the owner or an administrator may edit existing tenant details',403);
  if(user.role==='agent'&&existing.submittedByUID===user.uid) {
    const agentAllowed=new Set([...listingContentFields,'expectedAddressVersion','ownerUID','moderationAction','reason','expectedRevision']);
    if(Object.keys(req).some(key=>!agentAllowed.has(key)))return propertyError('Agents may edit listing content only',403);
  }
  if('addressVersion' in req)return propertyError('Address version is server controlled',400);
  const expectedAddressVersion=req.expectedAddressVersion;
  delete req.expectedAddressVersion;
  if(('structuredAddress' in req || expectedAddressVersion!==undefined) && (!Number.isSafeInteger(expectedAddressVersion)||Number(expectedAddressVersion)<0))return propertyError('Address: supply the current expectedAddressVersion',400);
  try {
    if('structuredAddress' in req)Object.assign(req,resolvePropertyAddress(req.structuredAddress,existing));
    else if(existing.structuredAddress && addressInputFields.some(key=>key in req&&JSON.stringify(req[key])!==JSON.stringify(existing[key])))return propertyError('Edit the structured address together; legacy aliases cannot replace it',400);
  }catch(error){return propertyError(error instanceof Error?error.message:'Invalid address',400);}
  if(!req.structuredAddress && !existing.structuredAddress) {
    for(const key of ['unitNumber','buildingName','city','state','zipCode'])if((req[key]===null||typeof req[key]==='string'&&!s(req[key]).trim())&&s(existing[key]).trim())delete req[key];
    if('location' in req || 'address' in req) {
      const value='location' in req?req.location:req.address;
      if(typeof value!=='string'||!value.trim())return propertyError('Address: enter a nonempty address',400);
      if('location' in req&&'address' in req&&req.location!==req.address)return propertyError('Address and location must agree',400);
      req.address=value;req.location=value;
    }
  }
  const addressChanged=addressInputFields.some(key=>key in req&&JSON.stringify(req[key])!==JSON.stringify(existing[key]));
  const addressExpected=(addressChanged || 'structuredAddress' in req) ? Number(expectedAddressVersion ?? existing.addressVersion ?? 0) : undefined;
  if('tenantEmail' in req&&req.tenantEmail!==existing.tenantEmail&&!(Array.isArray(existing.tenants)&&existing.tenants.length))return propertyError('Use the tenant invitation workflow to change tenancy contacts',400);
  if('moderationAction' in req)return moderateListing(req,id,user);
  if(Object.keys(req).some(key=>key.startsWith('moderation')))return propertyError('Moderation fields are server controlled',400);
  restoreFileReferences('properties',id,req,existing);
  if(typeof req.ownerUID==='string' && req.ownerUID!==existing.ownerUID) return propertyError('Unauthorized: You can only update your own properties',403);
  // A malformed owner field must not remove ownership while other flexible keys remain supported.
  if ('ownerUID' in req && typeof req.ownerUID!=='string') return propertyError('Unauthorized: You can only update your own properties',403);
  if(req.nextAgreementDraft!==undefined&&req.nextAgreementDraft!==null){const unchangedLegacy=sameNextAgreementDraft(req.nextAgreementDraft,existing.nextAgreementDraft);req.nextAgreementDraft=normalizeNextAgreementDraft(req.nextAgreementDraft,s(req.agreementEndDate||existing.agreementEndDate));const error=validateNextAgreementDraft(req.nextAgreementDraft,s(req.agreementEndDate||existing.agreementEndDate),unchangedLegacy);if(error)return propertyError(error,400);}
  const nextUnitCondition='unitCondition' in req?req.unitCondition:existing.unitCondition,nextStructure='structure' in req?req.structure:existing.structure;
  const furnishingContextChanged=('unitCondition' in req&&req.unitCondition!==existing.unitCondition)||('structure' in req&&req.structure!==existing.structure);
  if(!supportsFurnishedChecklist(nextUnitCondition,nextStructure)){
    if(furnishingContextChanged)req.furnishedChecklist=[];
    else delete req.furnishedChecklist;
  }else if('furnishedChecklist' in req)req.furnishedChecklist=activeFurnishedItems(req.furnishedChecklist,nextUnitCondition,nextStructure);
  try {req=normalizePurpose(req,existing);validateProperty(req,existing);delete req.rentScheduleVersion;model('Property',{...existing,...req},true);}catch(error){return propertyError(error instanceof Error?error.message:'Invalid property fields',400);}
  const allowed=new Set([...schemas.Property.map(field=>field.name),...additiveFields,...addressFields,'nextAgreementDraft','isRented']);
  for(const key of Object.keys(req))if(!allowed.has(key))return propertyError(`Unsupported property field: ${key}`,400);
  let images=existing.images;
  if(Array.isArray(req.images)) {
    const strings=req.images.filter((v):v is string=>typeof v==='string');
    images=strings.length?await uploadPropertyImages(strings,id,user,existing.createdAs==='tenant'||(req.listingType??existing.listingType)==='manage',(existing.images as string[])||[]):[];
  }
  if(Array.isArray(req.internalImages))req.internalImages=await uploadPropertyImages(req.internalImages as string[],id,user,true,(existing.internalImages as string[])||[]);
  const updates:RecordData={};
  for(const [key,value] of Object.entries(req)) {
    if(['id','createdAt','ownerUID','ownerName','ownerEmail','ownerPhone','ownerRole','agreementHistory','agreementRequest'].includes(key)) continue;
    if(key==='images') { updates[key]=images;continue; }
    if(key==='status'&&typeof value==='string'&&!['active','inactive'].includes(value)) continue;
    if(['isActive','isRented','isSold'].includes(key)) { updates[key]=value;continue; }
    if(key==='tenants'&&Array.isArray(value)) {
      const valid=value.filter(t=>isRecord(t)&&['email','firstName','lastName','phone'].some(k=>s(t[k]).trim()));
      const established=Array.isArray(existing.tenants)?existing.tenants.filter(isRecord):[];
      for(const tenant of valid as RecordData[]) {
        try{assertPersonalAddressKeys(tenant);}catch{return propertyError('Use the tenant workflow to edit personal addresses',400);}
        const prior=established.find(t=>t.id===tenant.id);
        if(['previousAddress','previousAddressStructured','previousAddressVersion'].some(key=>key in tenant&&JSON.stringify(tenant[key]??'')!==JSON.stringify(prior?.[key]??'')))return propertyError('Use the tenant workflow to edit personal addresses',400);
        try{validatePropertyRentSchedule({...tenant,...('leaseStartDate'in tenant?{agreementStartDate:tenant.leaseStartDate}:{}),...('leaseEndDate'in tenant?{agreementEndDate:tenant.leaseEndDate}:{})},prior?{...prior,agreementStartDate:prior.leaseStartDate,agreementEndDate:prior.leaseEndDate}:undefined);}catch(error){return propertyError(error instanceof Error?error.message:'Invalid tenant rent schedule',400);}
        const protectedNames=['ownerUID','propertyId','userUID','id','createdAt','linkConfirmationRequired','phoneE164','linkedAt','linkedByUID'];
        if(Object.keys(tenant).some(key=>protectedNames.some(field=>field.toLowerCase()===key.toLowerCase()&&field!==key)))return propertyError('Relationship field aliases cannot be changed',403);
        const previous=established.find(t=>t.id&&t.id===tenant.id);
        if(previous?.connectedOwnerUID)tenant.connectedOwnerUID=previous.connectedOwnerUID;
        if(previous?.userUID) {
          if(tenant.userUID&&tenant.userUID!==previous.userUID)return propertyError('Established tenant identities cannot be reassigned',403);
          tenant.userUID=previous.userUID;
          if('linkConfirmationRequired' in previous)tenant.linkConfirmationRequired=previous.linkConfirmationRequired;
        } else if(previous&&previous.linkConfirmationRequired!==true&&previous.email===tenant.email&&previous.phone===tenant.phone) {
          tenant.userUID='';delete tenant.linkConfirmationRequired;delete tenant.phoneE164;
        } else Object.assign(tenant,{userUID:'',phoneE164:validContact(tenant.phone),linkConfirmationRequired:true});
      }
      updates[key]=valid;continue;
    }
    updates[key]=value;
  }
  const now=new Date();
  for(const key of ['tenants','buyers']) if(Array.isArray(updates[key])) {
    for(const entry of updates[key] as unknown[]) if(isRecord(entry)) {
      if(!('createdAt' in entry)) entry.createdAt=now;
      if(!('updatedAt' in entry)) entry.updatedAt=now;
    }
  }
  updates.updatedAt=now;
  if(req.status==='inactive'||req.isActive===false)Object.assign(updates,{status:'inactive',isActive:false});
  else if(req.status==='active'||req.isActive===true)Object.assign(updates,{status:'active',isActive:true});
  // Keep the legacy address display alias synchronized with the form location.
  if ('location' in updates && !('address' in updates)) updates.address=updates.location;
  await writeProperty(id,updates,user,false,undefined,Number(expectedRentVersion),addressExpected);
  const updated=await getProperty(id);
  if(!updated) throw new Error('Property disappeared after update');
  await propertyUpdatedEffects(existing,updated,updates);
  return jsonResponse({success:true,message:'Property updated successfully',property:propertyResponse(updated,'normal',user.role==='admin'?'admin':'owner')});
}
async function writeProperty(id:string,updates:RecordData,user:Awaited<ReturnType<typeof requireUser>>,create=false,submission?:{ref:FirebaseFirestore.DocumentReference;events:TransactionalEmailEvent[]}, expectedRentVersion?:number, expectedAddressVersion?:number) {
  const db=getDatabase(),ref=properties().doc(id);
  if(Array.isArray(updates.tenants))for(const tenant of updates.tenants as RecordData[]) {tenant.id ||= randomUUID();tenant.createdAt ||= new Date();tenant.updatedAt=new Date();}
  const candidates:RecordData[]=[];
  if(create&&['tenant','admin'].includes(s(updates.createdAs)))candidates.push(await prepareLink('owner',id,s((updates.reportedOwner as RecordData).phone),user.uid,'','',(updates.reportedOwner as RecordData).email));
  if(Array.isArray(updates.tenants))for(const tenant of updates.tenants as RecordData[])if(tenant.isActive===true&&tenant.linkConfirmationRequired===true&&!tenant.userUID) {
    const ownerUID=s(updates.ownerUID)||(await ref.get()).data()?.ownerUID||'';
    candidates.push(await prepareLink('tenant',id,s(tenant.phone),user.uid,ownerUID,s(tenant.id),tenant.email));
  }
  if(create&&updates.adminIntake===true)for(const claim of candidates)Object.assign(claim,{adminIntake:true,adminAuthorizedByUID:user.uid});
const intents = create
  ? candidates.map(claim => {
      const tenant = (updates.tenants as RecordData[] | undefined)
        ?.find(t => t.id === claim.tenantId);

      return {
        claimId: s(claim.id),
        email: claim.relationship === 'owner'
          ? (updates.reportedOwner as RecordData)?.email
          : tenant?.email,
        property: {
          id,
          title: updates.title,
          propertyType: updates.propertyType,
          propertyCategory: updates.propertyCategory,
          configuration: updates.configuration,
          structure: updates.structure,
          buildingName: updates.buildingName,
          structuredAddress: updates.structuredAddress,
          city: updates.city,
          ...(claim.relationship === 'tenant'
            ? { ownerUID: updates.ownerUID }
            : {})
        },
        ...(claim.relationship === 'tenant' && tenant
          ? {
              tenant: {
                id: tenant.id,
                propertyId: id,
                ownerUID: updates.ownerUID,
                monthlyRent: tenant.monthlyRent,
                securityDeposit: tenant.securityDeposit,
                leaseStartDate: tenant.leaseStartDate,
                leaseEndDate: tenant.leaseEndDate,
                paymentDueDate: tenant.paymentDueDate
              }
            }
          : {})
      };
    })
  : [];  let invitationEvents:TransactionalEmailEvent[]=[];
  const participantIds:string[]=[];
  const submittedUpdates={...updates},activityOperationId=randomUUID();let committedUpdates:RecordData={};
  const result=await db.runTransaction(async tx=>{
    const updates:RecordData={...submittedUpdates,...(Array.isArray(submittedUpdates.tenants)?{tenants:submittedUpdates.tenants.map((t:RecordData)=>({...t}))}:{})};
    invitationEvents=[];participantIds.length=0;
    if(updates.adminIntake===true){const actor=(await tx.get(db.collection(COLLECTIONS.users).doc(user.uid))).data();if(actor?.role!=='admin'||actor.isActive===false)throw new AccessError(403,'Administrator access required');}
    if(submission&&(await tx.get(submission.ref)).exists)return false;
    const before=await tx.get(ref);
    if(create&&before.exists)throw new Error('Property ID conflict');
    if(!create) {if(!before.exists)throw new Error('Property not found');requirePropertyEditor(user,before.data()||{},true);if(isTenantSubmittedPropertyManager(user,before.data()||{})&&user.uid!==authorizedOwnerUID(before.data()||{})&&user.role!=='admin'){
      const allowed=new Set(['title','buildingName','propertyType','propertyCategory','structure','configuration','unitNumber','floor','location','address','structuredAddress','addressVersion','expectedAddressVersion','carpetArea','constructedArea','plotArea','areaUnit','carpetAreaUnit','constructedAreaUnit','plotAreaUnit','unitCondition','furnishedChecklist','images','internalImages','specificComments','description','amenities','possessionDate','status','isActive','updatedAt']);
      if(Object.keys(updates).some(key=>!allowed.has(key)))throw new AccessError(403,'Tenant submission edit contains protected fields');
    }validateCategoryEdit(updates,before.data()||{});}
    if(!create && expectedAddressVersion !== undefined) {
      if(Number(before.data()?.addressVersion||0)!==expectedAddressVersion)throw new ApiError(409,'Address changed; refresh the property before editing');
      if(addressInputFields.some(key=>key in updates&&JSON.stringify(updates[key])!==JSON.stringify(before.data()?.[key])))updates.addressVersion=expectedAddressVersion+1;
    }
    if(!create) {
      // Read canonical relationships in this transaction: stale UI/status cannot bypass the lock.
      const tenancy=await tx.get(db.collection(COLLECTIONS.tenants).where('propertyId','==',id).limit(51));
      if((tenancy.docs.length>50||propertyHasActiveTenancy(before.data()!,tenancy.docs.map(d=>d.data())))&&changedTenancyField(updates,before.data()!))throw new ApiError(409,ACTIVE_TENANCY_EDIT_NOTICE);
      reconcileRentTerms(before.data()!,updates,before.data()!,expectedRentVersion??Number(before.data()?.rentTermsVersion||0));
      applyListingEdit(before.data()||{},updates,user.uid);
      if(Array.isArray(updates.tenants)) {
        const current=Array.isArray(before.data()?.tenants)?before.data()!.tenants.filter(isRecord):[];
        for(const tenant of updates.tenants as RecordData[]) {
          const inventoryBefore=current.find((row:RecordData)=>row.id===tenant.id);
          for(const key of ['agreementInventory','inventoryHistory']){if(key in tenant&&JSON.stringify(tenant[key])!==JSON.stringify(inventoryBefore?.[key]))throw new ApiError(403,'Use the tenancy inventory workflow');if(inventoryBefore&&key in inventoryBefore)tenant[key]=inventoryBefore[key];}
          if(Object.keys(tenant).some(key=>['agreementinventory','inventoryhistory'].includes(key.toLowerCase())&&!['agreementInventory','inventoryHistory'].includes(key)))throw new ApiError(403,'Inventory aliases cannot be changed');
          const prior=current.find((row:RecordData)=>row.id===tenant.id);
          guardRentFields(tenant,prior);if(prior)reconcileRentTerms(prior,tenant,before.data()!,Number(prior.rentTermsVersion||0));
          if(prior?.userUID&&prior.userUID!==tenant.userUID)throw new ApiError(409,'Tenant identity changed; refresh before editing');
          if(prior?.linkConfirmationRequired===true&&tenant.linkConfirmationRequired!==true)throw new ApiError(409,'Pending tenancy must be confirmed through its invitation');
        }
        const incoming=updates.tenants as RecordData[];
        updates.tenants=[...incoming,...current.filter((row:RecordData)=>!incoming.some(t=>t.id===row.id)).map((row:RecordData)=>({...row,isActive:false,updatedAt:new Date()}))];
        if((updates.tenants as RecordData[]).length>50)throw new ApiError(409,'Tenant relationship history limit reached');
      }
    }
    const scheduleChanged=!create&&'rentSchedule'in updates&&!sameRentSchedule(updates.rentSchedule,before.data()?.rentSchedule);
    const records=Array.isArray(updates.tenants)||scheduleChanged?await tx.get(db.collection(COLLECTIONS.tenants).where('propertyId','==',id).limit(51)):null;
    if(records&&records.docs.length>50)throw new ApiError(409,'Tenant relationship history requires explicit reconciliation');
    if(scheduleChanged) {
      const prior=before.data()!,embedded:RecordData[]=Array.isArray(prior.tenants)?prior.tenants.filter(isRecord):[];
      const active=records!.docs.filter(doc=>doc.data().isActive===true);
      const next:RecordData[]=Array.isArray(updates.tenants)?updates.tenants:embedded.map(t=>({...t}));
      // A property-wide edit cannot choose between independently negotiated contracts.
      for(const doc of active) {
        const tenant=doc.data(),old=embedded.find(t=>t.id===doc.id);
        if(!old||old.isActive!==true||tenant.userUID!==old.userUID)throw new ApiError(409,'rentSchedule: tenancy relationships changed; use the tenancy workflow');
        for(const source of [tenant,old]) {
          if(Array.isArray(source.rentSchedule)&&source.rentSchedule.length&&!sameRentSchedule(source.rentSchedule,prior.rentSchedule))throw new ApiError(409,'rentSchedule: a tenancy has independent terms; use its agreement workflow');
          if((source.leaseStartDate||prior.agreementStartDate)!==prior.agreementStartDate||(source.leaseEndDate||prior.agreementEndDate)!==prior.agreementEndDate)throw new ApiError(409,'rentSchedule: tenancy dates differ from the property agreement');
        }
        const target=next.find(t=>t.id===doc.id);
        if(!target||target.isActive!==true)throw new ApiError(409,'rentSchedule: do not combine schedule edits with tenancy removal');
        if('rentSchedule'in target&&!sameRentSchedule(target.rentSchedule,old.rentSchedule)&&!sameRentSchedule(target.rentSchedule,updates.rentSchedule))throw new ApiError(409,'rentSchedule: conflicting tenant schedule');
        const patch:RecordData={rentSchedule:updates.rentSchedule,rentScheduleVersion:2};
        for(const [root,field]of [['monthlyRent','monthlyRent'],['paymentDueDate','paymentDueDate'],['agreementStartDate','leaseStartDate'],['agreementEndDate','leaseEndDate']])if(root in updates)patch[field]=updates[root];
        reconcileRentTerms({...rentContract(prior,tenant),rentTermsVersion:Number(tenant.rentTermsVersion||0)},patch,prior,Number(tenant.rentTermsVersion||0));
        Object.assign(target,{...tenant,...target,...patch,updatedAt:updates.updatedAt});
      }
      for(const old of embedded.filter(t=>t.isActive===true))if(!active.some(doc=>doc.id===old.id))throw new ApiError(409,'rentSchedule: canonical tenancy is missing; reconcile the relationship first');
      updates.tenants=next;
    }
    // Retain evidence scope atomically when a legacy Pre-Leased property changes purpose.
    const evidence=before.data()?.listingType==='pre_leased'&&updates.listingType&&updates.listingType!=='pre_leased'?await tx.get(db.collection(COLLECTIONS.documents).where('propertyId','==',id).limit(101)):null;
    if(evidence&&evidence.docs.length>100)throw new ApiError(409,'Evidence scope review is required before changing this property purpose');
    const bindMedia=await prepareMediaBindings(tx,user,'properties',id,id,{...(before.data()||{}),...updates},before.data()||{});
    if(!create&&['agreementStartDate','agreementEndDate','monthlyRent','rentSchedule','tenants'].some(key=>key in updates)) {
      const history=Array.isArray(before.data()?.agreementHistory)?before.data()!.agreementHistory:[];
      if(history.length>=500)throw new Error('Agreement history limit reached');
      updates.agreementHistory=[...history,{action:'property_terms_updated',actorUID:user.uid,at:new Date(),previousTerms:Object.fromEntries(['monthlyRent','agreementStartDate','agreementEndDate','securityDeposit'].map(key=>[key,before.data()?.[key]??''])),previousTenants:before.data()?.tenants||[]}];
    }
    const writeLinks=await stageLinks(tx,candidates,intents);invitationEvents=[...writeLinks.events];
    const tenantRefs=Array.isArray(updates.tenants)?await Promise.all((updates.tenants as RecordData[]).map(t=>tx.get(db.collection(COLLECTIONS.tenants).doc(s(t.id))))):[];
    const changeSummary=!create&&(user.uid===before.data()?.ownerUID||isTenantSubmittedPropertyManager(user,before.data()!))?propertyChangesText(propertyChangeSummary(before.data()!,{...before.data(),...updates})):undefined;
    const lifecycle=await stageAdminLifecycle(tx,propertyLifecycleEvents(id,create?null:before.data()!,{...(before.data()||{}),...updates},user.uid,`property:${id}:${create?'created':activityOperationId}`).map(event=>event.type==='property_added'&&submission?.events.some(mail=>mail.recipientRole==='admin')?{...event,emailDelivery:submission.events.find(mail=>mail.recipientRole==='admin')}:['property_pending_approval','rental_terms_changed'].includes(event.type)&&changeSummary!==undefined?{...event,changeSummary,changeStatus:s(updates.moderationStatus||before.data()?.moderationStatus)||'updated'}:event));invitationEvents.push(...lifecycle.events);
    const participants=await stagePropertyParticipantEvents(tx,create?null:before.data()!,{...(before.data()||{}),...updates,id},updates);participantIds.push(...participants.ids);
    const meaningful=!create&&Object.entries(updates).some(([key,value])=>!['id','updatedAt','agreementHistory','rentTermsVersion','tenancyRevision'].includes(key)&&JSON.stringify(before.data()?.[key])!==JSON.stringify(value));
    const activityEvents=propertyLifecycleEvents(id,before.data()!,{...before.data(),...updates},user.uid,'check');
    const isOwnerEditor=!!before.data()&&user.uid===authorizedOwnerUID(before.data()!);
    const activity=meaningful&&!activityEvents.some(event=>['rental_terms_changed','tenant_assigned','tenant_removed','tenant_replaced'].includes(event.type))?await stagePropertyActivity(tx,user,{...before.data(),...updates,id},{recordId:id,id:`${id}:${activityOperationId}`,tenantScope:isOwnerEditor?'all':'none',notifyAdmin:activityEvents.length===0,eventType:'property.updated',type:'property_update',title:'Property details updated',details:'Property registration details changed',status:s(updates.moderationStatus||before.data()?.moderationStatus)||'updated',...(changeSummary!==undefined?{changeSummary}:{})}):null;
    if(activity)participantIds.push(...activity.ids);
    if(Array.isArray(updates.tenants)) {
      for(const tenantRef of tenantRefs)if(tenantRef.exists&&tenantRef.data()?.propertyId!==id)throw new AccessError(403,'Tenant belongs to another property');
      for(const record of records?.docs||[])if(!(updates.tenants as RecordData[]).some(t=>t.id===record.id))tx.update(record.ref,{isActive:false,updatedAt:new Date()});
      for(const tenant of updates.tenants as RecordData[])tx.set(db.collection(COLLECTIONS.tenants).doc(s(tenant.id)),{...storeModel('Tenant',model('Tenant',{...tenant,propertyId:id,ownerUID:updates.ownerUID||before.data()?.ownerUID})),...(tenant.alternatePhone?{alternatePhone:tenant.alternatePhone}:{})},{merge:true});
      if(!create)updates.rentalStatus=(updates.tenants as RecordData[]).some(t=>t.isActive===true)?'rented':'available';
    }
    for(const doc of evidence?.docs||[])if(doc.data().accessScope!==PRE_LEASED_EVIDENCE)tx.set(doc.ref,{accessScope:PRE_LEASED_EVIDENCE},{merge:true});
    writeLinks();
    lifecycle.write();participants.write();activity?.write();
    bindMedia();
    if(create)tx.create(ref,updates);else tx.update(ref,updates);
    if(submission){tx.create(submission.ref,{propertyId:id,submitterUID:user.uid,createdAt:new Date()});writeEmailOutbox(tx,submission.events);}
    committedUpdates=updates;return true;
  });
  if(result)Object.assign(updates,committedUpdates);
  if(result)dispatchNotificationIntents(participantIds);
  if(result&&invitationEvents.length)dispatchEmailOutbox(invitationEvents);
  return result;
}

const moderationFields=['moderationStatus','moderationRevision','moderationSubmittedAt','moderationReviewedAt','moderationReviewerUID','moderationReason','moderationHistory'];
// Operational tenancy and archive changes retain approval. Changes to published
// listing content require another review, including edits to legacy listings.
const listingContentFields=[...purposeFields,'structuredAddress','title','description','address','location','city','state','zipCode','propertyType','propertyCategory','listingType','configuration','unitNumber','floor','carpetArea','constructedArea','plotArea','areaUnit','carpetAreaUnit','constructedAreaUnit','plotAreaUnit','squareFeet','buildingName','structure','bedrooms','bathrooms','monthlyRent','sellingPrice','price','images','amenities','projectCondition','isPreLeased','preLeasedType','rentalIncome','purpose','specificRequirement'];
function applyListingEdit(before:RecordData,updates:RecordData,uid:string) {
  if(before.createdAs==='tenant'||!['rent','sell','sell_rent','pre_leased'].includes(s(updates.listingType??before.listingType)))return;
  const changed=listingContentFields.some(key=>key in updates&&JSON.stringify(updates[key])!==JSON.stringify(before[key]));
  if(!changed)return;
  const revision=Number(before.moderationRevision||0)+1,at=new Date();
  const history=Array.isArray(before.moderationHistory)?before.moderationHistory:[];
  if(history.length>=500)throw new ApiError(409,'Listing decision history limit reached');
  Object.assign(updates,{moderationStatus:'pending_review',moderationRevision:revision,moderationSubmittedAt:at,moderationReason:'',moderationHistory:[...history,{action:'resubmitted',actorUID:uid,at,revision}]});
}
async function moderateListing(req:RecordData,id:string,user:Awaited<ReturnType<typeof requireUser>>) {
  if(Object.keys(req).some(key=>!['moderationAction','reason','expectedRevision'].includes(key)))throw new ApiError(400,'Submit moderation separately from property edits');
  const action=s(req.moderationAction),reason=s(req.reason).trim();
  if(!['approve','reject','request_changes','resubmit'].includes(action)||('reason' in req&&typeof req.reason!=='string')||reason.length>2000)throw new ApiError(400,'Invalid moderation decision');
  if(['reject','request_changes'].includes(action)&&!reason)throw new ApiError(400,'A reason is required');
  if(action!=='resubmit'&&user.role!=='admin')throw new AccessError(403,'Administrator access required');
  const ref=properties().doc(id);
  const current=await getProperty(id);
  const recipient=await getUser(s(current?.submittedByUID||current?.ownerUID));
  let events:TransactionalEmailEvent[]=[];
  await getDatabase().runTransaction(async tx=>{
    const doc=await tx.get(ref),before=doc.data();
    if(!before)throw new ApiError(404,'Property not found');
    requirePropertyEditor(user,before);
    if(!Number.isInteger(req.expectedRevision)||req.expectedRevision!==Number(before.moderationRevision||0))throw new ApiError(409,'Listing changed; refresh before deciding');
    if(action==='resubmit'?!['rejected','changes_requested'].includes(s(before.moderationStatus)):before.moderationStatus!==undefined&&before.moderationStatus!=='pending_review')throw new ApiError(409,'Invalid listing moderation transition');
    const history=Array.isArray(before.moderationHistory)?before.moderationHistory:[];
    if(history.length>=500)throw new ApiError(409,'Listing decision history limit reached');
    if(action==='approve'&&leaseExpired(before))throw new ApiError(400,'Expired lease requires updated evidence and review');
    const at=new Date(),revision=Number(before.moderationRevision||0)+1;
    const status=action==='approve'?'approved':action==='reject'?'rejected':action==='request_changes'?'changes_requested':'pending_review';
    events=propertyNotificationEvents({...before,id,moderationRevision:revision,moderationReason:reason},recipient||{},status);
    const lifecycle=await stageAdminLifecycle(tx,[{type:`property_${status}`,propertyId:id,actorUID:user.uid,eventId:`property:${id}:${revision}:${status}`,title:'Property moderation updated',message:`Listing decision: ${status.replaceAll('_',' ')}.`}]);
    events.push(...lifecycle.events);lifecycle.write();writeEmailOutbox(tx,events.filter(e=>!lifecycle.events.includes(e)));
    tx.update(ref,{moderationStatus:status,moderationRevision:revision,moderationReason:reason,updatedAt:at,...(action==='resubmit'?{moderationSubmittedAt:at}:{moderationReviewedAt:at,moderationReviewerUID:user.uid}),moderationHistory:[...history,{action,actorUID:user.uid,reason,at,revision}]});
  });
  dispatchEmailOutbox(events);
  const property=await getProperty(id);
  return jsonResponse({success:true,message:'Listing moderation updated',property:propertyResponse(property!,'normal',user.role==='admin'?'admin':'owner')});
}

// Keep the legacy native adapter's plain-text responses out of property API clients.
export function propertyJsonRoute<T extends unknown[]>(handler:(request:Request,...args:T)=>Promise<Response>|Response) {
  return async(request:Request,...args:T)=>{
    const response=await handler(request,...args);
    if(request.method==='OPTIONS'||request.method==='HEAD'||response.headers.get('content-type')?.includes('application/json'))return response;
    const message=response.ok?'Unexpected property API response':(await response.text()).trim();
    return jsonResponse({success:false,message:message||'Property request failed'},response.ok?502:response.status);
  };
}
