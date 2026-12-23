"use client";
import {showFieldErrors} from '@/lib/form-feedback';
import {FormRequestError} from '@/lib/form-response';
import {hasEligibleAgreement} from "@/lib/agreement-eligibility";
import {formatDisplayDate, formatDisplayDateTime} from '@/lib/date-format';

import AgreementInventoryPanel from './AgreementInventoryPanel';
import {InventoryEditor,InventorySnapshot} from './InventoryEditor';
import {propertyInventory,inventoryError,type InventoryItem} from '@/lib/agreement-inventory';
import styles from "./AgreementWorkspace.module.css";
import { useEffect,useState,useRef } from 'react';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useParams,useLocation,Link } from '@/lib/navigation';
import { renewalFields,renewalPrefill,workflowRequest,type WorkflowProperty } from '@/lib/client-workflows';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/ui/dialog';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Card,CardHeader,CardTitle,CardContent } from '@/ui/card';
import RentScheduleEditor from '@/components/RentScheduleEditor';
import {buildRenewalSchedule} from '@/lib/rent-resolution';
import {calculateAgreementEndDate,type RentScheduleRow} from '@/lib/rent-schedule';
import AmountInWords from '@/components/AmountInWords';

const renewalGroups=[
  {title:'Rent & Deposit',keys:['monthlyRent','securityDeposit']},
  {title:'Agreement Dates & Duration',keys:['agreementPeriod','agreementStartDate','agreementEndDate']},
  {title:'Payment & Maintenance',keys:['paymentDueDate']},
  {title:'Additional Terms',keys:['noticePeriod','lockInPeriod','escalationPercentage','escalationAmount','unitCondition']},
];
const renewalLabels:Record<string,string>={monthlyRent:'Monthly rent',agreementPeriod:'Agreement duration',escalationPercentage:'Rent increase (%)',escalationAmount:'Fixed rent increase'};
const currency=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
const displayTerm=(key:string,value:unknown)=>{
  if(value===undefined||value===null||value==='')return 'Not provided';
  if(['monthlyRent','securityDeposit','escalationAmount'].includes(key)&&Number.isFinite(Number(value)))return currency.format(Number(value));
  if(key==='agreementStartDate'||key==='agreementEndDate')return formatDisplayDate(value);
  if(key==='maintenanceToBePaidBy')return ({owner:'Owner',tenant:'Tenant',shared:'Shared'} as Record<string,string>)[String(value)]||String(value);
  return String(value);
};
const historyLabel=(action:string)=>({consent_requested:'Renewal requested',consent_accepted:'Renewal request accepted',consent_rejected:'Renewal request declined',request:'Request submitted',approve:'Agreement approved',reject:'Request declined'} as Record<string,string>)[action]||action.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());

export default function AgreementWorkflow({renew}:{renew:boolean}) {
  const {propertyId}=useParams();const location=useLocation();const {user,loading:authLoading}=useAuth();const cache=useQueryClient();
  const [confirmRenewal,setConfirmRenewal]=useState(false),[selectedTenancy,setSelectedTenancy]=useState('');
  const submitting=useRef(false),validationRoot=useRef<HTMLElement>(null);
  const [renewalRows,setRenewalRows]=useState<RentScheduleRow[]>([]);
  const [renewInventoryVersion,setRenewInventoryVersion]=useState(0);
  const [renewInventory,setRenewInventory]=useState(false),[inventoryTenant,setInventoryTenant]=useState(''),[inventory,setInventory]=useState<InventoryItem[]>([]);
  const [terms,setTerms]=useState<Record<string,string>>({});const [notice,setNotice]=useState('1 Month');
  const [start,setStart]=useState(new Date().toISOString().slice(0,10));const [end,setEnd]=useState('');
  const [busy,setBusy]=useState(false),[feedback,setFeedback]=useState(''),[failure,setFailure]=useState('');
  const [contactBusy,setContactBusy]=useState(false),[contactFeedback,setContactFeedback]=useState(''),[contactFailure,setContactFailure]=useState(''),[contactEmailNote,setContactEmailNote]=useState('');
  const contactSubmitting=useRef(false),contactIdempotencyKey=useRef('');
  const query=useQuery({queryKey:['agreement',propertyId,user?.uid],enabled:!!user&&!!propertyId,queryFn:()=>workflowRequest<{property:WorkflowProperty}>(`properties/${propertyId}`)});
  const property=query.data?.property,owner=property?.ownerUID===user?.uid||property?.userRole==='admin';
  const member=owner||property?.userRole==='tenant';
  const canContactAdmin=!!user&&!!property&&(property.ownerUID===user.uid||property.userRole==='tenant');
  const pending=property?.agreementRequest?.status==='pending'?property.agreementRequest:undefined;
  const consent=pending?.kind==='renewal'?pending:undefined;
  const renewalTenancies=property?.tenants?.filter(t=>t.isActive&&t.id)||[];
  const tenancyId=selectedTenancy||consent?.tenancyId||(renewalTenancies.length===1?renewalTenancies[0].id:'')||'';
  const isParty=!!property&&(property.ownerUID===user?.uid||renewalTenancies.some(t=>t.id===tenancyId&&t.userUID===user?.uid));
  const requestedTarget=new URLSearchParams(location.search).get('request'),staleTarget=!!requestedTarget&&requestedTarget!==property?.agreementRequest?.id;
  const consentExpired=!!consent?.expiresAt&&!(new Date(consent.expiresAt).getTime()>Date.now());
  const consentCurrent=!!consent&&consent.baseRentTermsVersion===Number(property?.rentTermsVersion||0)&&consent.baseTenancyRevision===Number(property?.tenancyRevision||0)&&!consentExpired&&!staleTarget&&consent.ownerUID===property?.ownerUID&&consent.tenantUID===renewalTenancies.find(t=>t.id===consent.tenancyId)?.userUID;
  const renewalReady=renewalTenancies.length===1&&!!consent&&consent.consentStatus==='accepted'&&consentCurrent&&['preparation','proposal'].includes(consent.phase||'');
  const proposalPending=consent?.phase==='proposal';
  const completed=property?.agreementRequest?.kind==='renewal'&&property.agreementRequest.status==='completed';
  const declined=property?.agreementRequest?.kind==='renewal'&&property.agreementRequest.status==='rejected';
  useEffect(()=>{if(property){const next={...renewalPrefill(property),...(pending?.proposedTerms||pending?.terms||{})};setTerms(next);setRenewalRows(pending?.rentSchedule||buildRenewalSchedule(next));setNotice(String(pending?.noticePeriod||property.noticePeriod||'1 Month'));if(pending?.noticeStartDate||property.noticeStartDate)setStart(String(pending?.noticeStartDate||property.noticeStartDate).slice(0,10));setEnd(String(pending?.terminationDate||property.anticipatedTerminationDate||'').slice(0,10));}},[property?.id,pending?.id,pending?.phase]);
  async function requestConsent(action:string){
    if(!property||busy||submitting.current)return;
    submitting.current=true;setBusy(true);setFailure('');setFeedback('');
    try{
      await workflowRequest('agreements/request-renewal',{propertyId:property.id,action,tenancyId,...(consent?{requestId:consent.id}:{}),expectedRentTermsVersion:Number(property.rentTermsVersion||0),expectedTenancyRevision:Number(property.tenancyRevision||0)});
      setConfirmRenewal(false);await query.refetch();await cache.invalidateQueries({queryKey:['userProperties']});
      setFeedback(action==='accept-consent'?'Renewal preparation accepted. Final terms still require separate approval.':action==='reject-consent'?'Renewal request rejected. Current agreement is unchanged.':'Renewal request sent to the other party.');
    }catch(error){
      if(error instanceof FormRequestError&&error.kind==='conflict'){
        const latest=await query.refetch().catch(()=>null);
        setConfirmRenewal(false);
        setFailure(latest&&!latest.isError?'The renewal request could not be completed. The latest agreement state has been loaded; review it before trying again.':'The renewal request could not be completed. Refresh the agreement before trying again.');
      }else setFailure(error instanceof Error?error.message:'Could not update renewal consent');
    }finally{submitting.current=false;setBusy(false);}
  }
  async function submit(action:string) {
    if(!property||busy||submitting.current)return;
    if(renew&&!renewalReady){setFailure('The other party must accept this renewal request first.');return;}
    if(!hasEligibleAgreement(property)){setFailure('An eligible rental agreement is required.');return;}
    if(renewInventory&&action==='request'&&inventoryError(inventory)){setFailure(inventoryError(inventory));return;}
    if(!renew&&action==='terminate'&&!window.confirm('Finalize termination? Current tenancy ends; agreement history is retained.'))return;
    submitting.current=true;setBusy(true);setFailure('');setFeedback('');
    try {
      const endpoint=`agreements/${renew?(owner?'renew':'request-renewal'):(owner?'terminate':'request-termination')}`;
      const body={...(renew?{expectedRentTermsVersion:Number(property.rentTermsVersion||0)}:{}),...(renew&&owner&&renewInventory&&action==='request'?{inventory,inventoryTenantId:inventoryTenant,expectedInventoryVersion:renewInventoryVersion}:{}),propertyId:property.id,...(renew?{tenancyId}:{}),action,...(pending?{requestId:pending.id}:{}),...(renew&&action==='request'?{terms:{...Object.fromEntries(Object.entries(terms).filter(([,value])=>value!=='')),rentSchedule:renewalRows}}:!renew&&action!=='terminate'?{noticePeriod:notice,...(notice?{noticeStartDate:start,terminationDate:end}:{})}:{})};
      await workflowRequest(endpoint,body);
      await Promise.all([query.refetch(),cache.invalidateQueries({queryKey:['agreementInventory']}),cache.invalidateQueries({queryKey:['userProperties']}),cache.invalidateQueries({queryKey:['property',property.id]})]);
      setFeedback(action==='reject'?'Request rejected.':renew&&action==='approve'?'Renewal approved. Agreed terms updated.':!renew&&action==='terminate'?'Agreement terminated; history retained.':owner&&!renew?'Notice recorded. Final termination requires an owner decision.':'Request submitted; pending owner approval.');
    }catch(error){if(error instanceof FormRequestError&&error.kind==='validation'&&validationRoot.current){validationRoot.current.querySelectorAll<HTMLDetailsElement>('details[data-renewal-form]').forEach(section=>{section.open=true;});showFieldErrors(validationRoot.current,Object.fromEntries(Object.entries(error.fields).map(([key,value])=>[key.replace(/^terms\./,''),value])));}setFailure(error instanceof Error?error.message:'Could not save agreement');}finally{submitting.current=false;setBusy(false);}
  }
  async function contactAdmin(){
    if(!property||!canContactAdmin||contactSubmitting.current)return;
    contactSubmitting.current=true;setContactBusy(true);setContactFailure('');setContactFeedback('');setContactEmailNote('');
    if(!contactIdempotencyKey.current)contactIdempotencyKey.current=window.crypto.randomUUID();
    try{
      const result=await workflowRequest<{message:string;emailStatus:string}>('agreements/renewal-assistance',{propertyId:property.id,idempotencyKey:contactIdempotencyKey.current});
      setContactFeedback('Your request has been sent to Admin.');
      if(result.emailStatus==='sent')setContactEmailNote('The Admin email was accepted by the email provider; delivery confirmation is not available here.');
      else if(['failed','exhausted','permanent_failure','reconciliation_required'].includes(result.emailStatus))setContactEmailNote('Your request is saved, but Admin email delivery needs attention.');
      else setContactEmailNote('Admin email delivery is queued and may still be processing.');
      contactIdempotencyKey.current='';
    }catch(error){
      setContactFailure(error instanceof Error?`${error.message} You can retry this request.`:'Could not send your request. Please try again.');
    }finally{contactSubmitting.current=false;setContactBusy(false);}
  }
  const contactButton=<Button type="button" variant="outline" disabled={contactBusy} onClick={()=>void contactAdmin()}>{contactBusy?'Sending...':'Contact Admin'}</Button>;
  return <main ref={validationRoot} className={`container mx-auto max-w-5xl px-4 py-8 space-y-5 ${styles.workspace} ${renew?styles.renewal:''}`}>
    <Link className={styles.back} to="/manage-property">← Manage Property</Link>
    <Card className={styles.panel}><CardHeader><CardTitle>{renew?'Agreement Renewal':'Agreement termination'}</CardTitle></CardHeader><CardContent className="space-y-5">
      {(authLoading||query.isLoading)&&<p role="status">Loading agreement…</p>}
      {(query.error||failure)&&<p role="alert" className="text-destructive">{query.error?.message||failure}</p>}
      {!authLoading&&!user&&<Link to="/auth">Sign in to manage agreements</Link>}
      {property&&<><h2 className="font-semibold break-words">{String(property.buildingName||property.title)}{property.unitNumber?' / '+String(property.unitNumber):''}</h2>
        {renew?<div className={styles.context}><span>Current agreement ends <strong>{formatDisplayDate(property.agreementEndDate)}</strong></span><span className={styles.status}>{completed?'Renewed':declined?'Declined':consentExpired?'Request expired':proposalPending?'Awaiting final approval':renewalReady?'Request accepted':consent?.consentStatus==='pending'?'Awaiting consent':String(property.agreementStatus||'Active').replaceAll('_',' ').replace(/^./,c=>c.toUpperCase())}</span></div>:<>        <p>Agreement status: {String(property.agreementStatus||'Active')} · {owner?'Owner':'Tenant'}</p>
        <p className="text-sm">Current rent: ₹{String(property.effectiveMonthlyRent||property.monthlyRent||'Not supplied')} · {formatDisplayDate(property.agreementStartDate)} → {formatDisplayDate(property.agreementEndDate)}</p>
        {pending&&(!renew||renewalReady)&&<p className={styles.notice}>{renew?'Renewal terms require final Owner/Admin approval. Consent to begin renewal does not approve these terms.':'Pending '+pending.kind+' request. Existing terms remain in effect until the owner decides.'}</p>}
</>}
        {renew&&completed&&<section className={styles.statePanel}><h3>Agreement renewed successfully.</h3><dl className={styles.detailGrid}>{['agreementStartDate','agreementEndDate','monthlyRent','securityDeposit','paymentDueDate'].map(key=><div key={key}><dt>{renewalLabels[key]||renewalFields.find(([field])=>field===key)?.[1]}</dt><dd>{displayTerm(key,property[key])}</dd></div>)}</dl></section>}
        {renew&&member&&!hasEligibleAgreement(property)&&<p role="status">This property has no eligible active agreement to renew.</p>}
        {renew&&member&&!renewalReady&&<section className={styles.statePanel} aria-label="Renewal permission">
          {renewalTenancies.length>1&&<div><Label htmlFor="renewal-tenancy">Agreement tenancy</Label><select id="renewal-tenancy" className="w-full rounded border p-2" value={tenancyId} onChange={event=>setSelectedTenancy(event.target.value)}><option value="">Select tenancy</option>{renewalTenancies.filter(t=>owner||t.userUID===user?.uid).map(t=><option key={t.id} value={t.id}>{t.firstName||'Tenant'}{t.leaseEndDate?' / '+formatDisplayDate(t.leaseEndDate):''}</option>)}</select><p role="status">More than one tenancy is active. Contact Admin to review the correct agreement.</p></div>}
          {consent?.consentStatus==='pending'&&consentCurrent?<>
            <h3>{consent.counterpartUID===user?.uid?`${consent.requestedBy===property.ownerUID?'Owner':'Tenant'} would like to renew this agreement.`:'Renewal request sent'}</h3><p>{consent.counterpartUID===user?.uid?'Accepting starts renewal preparation, not approval of the final rent or contract.':`Waiting for ${consent.requestedBy===property.ownerUID?'Tenant':'Owner'} approval.`}</p>
            {consent.requestedAt&&<p>Requested: {formatDisplayDateTime(consent.requestedAt)}</p>}
            {consent.counterpartUID===user?.uid&&<div className="flex flex-wrap gap-3"><Button disabled={busy} onClick={()=>void requestConsent('accept-consent')}>Accept Request</Button><Button variant="outline" disabled={busy} onClick={()=>void requestConsent('reject-consent')}>Decline Request</Button></div>}
            {canContactAdmin&&<div className="flex flex-wrap gap-3">{contactButton}</div>}
          </>:<>
            {consentExpired&&<p role="status">This renewal request has expired. Request consent again to continue.</p>}
            {consent&&!consentCurrent&&!consentExpired&&<p role="status">The agreement has changed. New counterpart consent is required.</p>}
            {declined&&<p role="status">Renewal request declined. Your current agreement remains unchanged.</p>}
            {staleTarget&&<p role="status">This renewal link is no longer current. <Link to={`/renew-agreement/${property.id}`}>View current agreement renewal</Link></p>}
            {!consent&&!declined&&!completed&&hasEligibleAgreement(property)&&<p>Would you like to renew this agreement?</p>}
            <div className="flex flex-wrap gap-3">
              {isParty&&!staleTarget&&<Button disabled={busy||!hasEligibleAgreement(property)||renewalTenancies.length!==1} onClick={()=>setConfirmRenewal(true)}>Request Renewal</Button>}
              {canContactAdmin&&contactButton}
            </div>
            {!isParty&&<p>The Owner or Tenant must request renewal first.</p>}{renewalTenancies.length===0&&<p>A confirmed tenancy is required. Contact Admin to review this property.</p>}
          </>}
        </section>}
        {renew&&renewalReady&&<section className={styles.statePanel}><h3>{proposalPending?'Renewal agreement submitted.':'Renewal request accepted.'}</h3><p>{proposalPending?'Awaiting final Owner/Admin approval. Your current agreement remains unchanged.':'Prepare the new terms below. Final approval is still required.'}</p>{canContactAdmin&&<div className="flex flex-wrap gap-3">{contactButton}</div>}</section>}
        {contactFailure&&<p role="alert" className="text-destructive">{contactFailure}</p>}
        {contactFeedback&&<p role="status">{contactFeedback}{contactEmailNote&&<span className="block text-sm">{contactEmailNote}</span>}</p>}
        {member&&property.agreementStatus!=='terminated'&&(!renew||renewalReady)&&<form onSubmit={e=>{e.preventDefault();void submit('request');}} className="space-y-4">
          {renew?<>
            <details open data-renewal-form className={styles.formDetails}><summary>{proposalPending?'Review Renewal Agreement':'Prepare Renewal Agreement'}</summary>
            {renewalGroups.map(group=><fieldset key={group.title} className={styles.fieldGroup}><legend>{group.title}</legend>
              {proposalPending?<dl className={styles.detailGrid}>{renewalFields.filter(([key])=>group.keys.includes(key)).map(([key,label])=><div key={key}><dt>{renewalLabels[key]||label}</dt><dd>{displayTerm(key,terms[key])}</dd></div>)}{group.title==='Payment & Maintenance'&&<div><dt>Maintenance paid by</dt><dd>{displayTerm('maintenanceToBePaidBy',terms.maintenanceToBePaidBy)}</dd></div>}</dl>:<div className={styles.fieldGrid}>
                {renewalFields.filter(([key])=>group.keys.includes(key)).map(([key,label])=><div key={key}><Label htmlFor={key}>{renewalLabels[key]||label}{['monthlyRent','agreementStartDate','agreementEndDate'].includes(key)&&<span className={styles.required} aria-label="required"> *</span>}</Label><Input id={key} aria-required={['monthlyRent','agreementStartDate','agreementEndDate'].includes(key)} type={key==='paymentDueDate'?'number':key==='agreementStartDate'||key==='agreementEndDate'?'date':'text'} inputMode={['monthlyRent','securityDeposit','escalationAmount','escalationPercentage'].includes(key)?'decimal':undefined} min={key==='paymentDueDate'?1:undefined} max={key==='paymentDueDate'?31:undefined} step={key==='paymentDueDate'?1:undefined} value={terms[key]||''} onChange={e=>setTerms(current=>{const next={...current,[key]:e.target.value};if(key==='agreementPeriod'||key==='agreementStartDate')next.agreementEndDate=calculateAgreementEndDate(next.agreementStartDate||'',next.agreementPeriod||'');return next;})}/>{['monthlyRent','securityDeposit','escalationAmount'].includes(key)&&<><small className={styles.amount}>{terms[key]&&Number.isFinite(Number(terms[key]))?displayTerm(key,terms[key]):''}</small><AmountInWords amount={terms[key]}/></>}</div>)}
                {group.title==='Payment & Maintenance'&&<div><Label htmlFor="maintenance-payer">Maintenance paid by</Label><select id="maintenance-payer" className="h-10 w-full rounded border px-3" value={terms.maintenanceToBePaidBy||''} onChange={e=>setTerms({...terms,maintenanceToBePaidBy:e.target.value})}><option value="">Select</option><option value="owner">Owner</option><option value="tenant">Tenant</option><option value="shared">Shared</option></select></div>}
              </div>}
            </fieldset>)}
            </details>
          </>:<div className="grid gap-4 sm:grid-cols-3"><div><Label htmlFor="notice-period">Notice period</Label><Input id="notice-period" value={notice} onChange={e=>setNotice(e.target.value)}/></div><div><Label htmlFor="notice-start">Notice start</Label><Input id="notice-start" type="date" value={start} onChange={e=>setStart(e.target.value)} required/></div><div><Label htmlFor="termination-date">Termination date</Label><Input id="termination-date" type="date" min={start} value={end} onChange={e=>setEnd(e.target.value)} required/></div></div>}
          {renew&&<fieldset disabled={!!proposalPending}><legend>Renewal rent schedule</legend><RentScheduleEditor value={renewalRows} onChange={proposalPending?()=>{}:rows=>{setRenewalRows(rows);if(rows[0])setTerms(current=>current.monthlyRent===rows[0].amount?current:{...current,monthlyRent:rows[0].amount});}} start={terms.agreementStartDate||''} end={terms.agreementEndDate||''} rent={terms.monthlyRent||''} percentage={terms.escalationPercentage} fixed={terms.escalationAmount}/></fieldset>}
          {renew&&owner&&!proposalPending&&<section className="space-y-3"><label><input type="checkbox" checked={renewInventory} onChange={e=>{setRenewInventory(e.target.checked);const t=property.tenants?.find(t=>t.isActive&&t.id);setInventoryTenant(t?.id||'');setRenewInventoryVersion(t?.agreementInventory?.version||0);setInventory((t?.agreementInventory?.items??propertyInventory(property.furnishedChecklist)).map(item=>({...item})));}}/> Prepare a new inventory snapshot for this renewal</label>{renewInventory&&<><select aria-label="Renewal inventory tenancy" value={inventoryTenant} onChange={e=>{setInventoryTenant(e.target.value);const t=property.tenants?.find(t=>t.id===e.target.value);setRenewInventoryVersion(t?.agreementInventory?.version||0);setInventory((t?.agreementInventory?.items??propertyInventory(property.furnishedChecklist)).map(item=>({...item})));}}>{property.tenants?.filter(t=>t.isActive&&t.id).map(t=><option key={t.id} value={t.id}>{t.firstName||'Tenant'}</option>)}</select><InventoryEditor items={inventory} onChange={setInventory}/><p>Previous inventory remains unchanged. The new version requires tenant confirmation after renewal approval.</p></>}</section>}
          {renew&&pending?.inventoryProposal&&<InventorySnapshot snapshot={pending.inventoryProposal.snapshot}/>}
          <div className="flex flex-wrap gap-3">
            {(!pending||renew&&pending.phase==='preparation')&&<Button disabled={busy||!hasEligibleAgreement(property)} type="submit">{renew?'Submit Renewal Agreement':owner?'Serve notice':'Request termination'}</Button>}
            {owner&&pending&&(!renew||proposalPending)&&pending.kind===(renew?'renewal':'termination')&&<>{renew?<Button type="button" disabled={busy||!hasEligibleAgreement(property)} onClick={()=>void submit('approve')}>Approve Agreement</Button>:<Button type="button" disabled={busy||!hasEligibleAgreement(property)||!start||!end} onClick={()=>void submit('request')}>Approve notice</Button>}<Button type="button" variant="outline" disabled={busy||!hasEligibleAgreement(property)} onClick={()=>void submit('reject')}>{renew?'Decline Agreement':'Reject request'}</Button></>}
            {owner&&!renew&&<Button type="button" variant="destructive" disabled={busy||!hasEligibleAgreement(property)} onClick={()=>void submit('terminate')}>Finalize termination</Button>}
          </div>
        </form>}
        {!member&&<p role="alert">Only the property owner or current tenant can use this workflow.</p>}
        {feedback&&(!renew||!property.agreementRequest)&&<p role="status">{feedback}</p>}
        {(!renew||renewalReady)&&property.tenants?.filter(t=>t.id&&(owner||t.userUID===user?.uid)).map(t=><AgreementInventoryPanel key={t.id} tenantId={t.id!} owner={owner} label={t.firstName||'Tenant'} initialItems={propertyInventory(property.furnishedChecklist)}/>)}
        <Link to={`/attach-documents/${property.id}`}>Agreement documents and receipts</Link>
      </>}
    </CardContent></Card>
    <Dialog open={confirmRenewal} onOpenChange={open=>{if(!busy)setConfirmRenewal(open);}}><DialogContent><DialogHeader><DialogTitle>Request agreement renewal?</DialogTitle><DialogDescription>The other party will be asked whether they want to begin renewal. This does not approve new contractual terms.</DialogDescription></DialogHeader><Button disabled={busy} onClick={()=>void requestConsent('request-consent')}>Send Renewal Request</Button></DialogContent></Dialog>
    {property&&!renew&&<Card className={styles.panel}><CardHeader><CardTitle>Agreement history</CardTitle></CardHeader><CardContent>{!property.agreementHistory?.length?<p>No agreement changes recorded.</p>:<ol className="space-y-3">{property.agreementHistory.map((event,index)=><li key={index} className="rounded border p-3 break-words"><p>{event.action.replaceAll('_',' ')} · {formatDisplayDateTime(event.at)}</p>{event.previousTerms&&<details><summary>Previous agreed terms</summary><dl>{Object.entries(event.previousTerms).map(([key,value])=><div key={key}>{key}: {/Date$/.test(key)?formatDisplayDate(value):String(value)}</div>)}</dl></details>}</li>)}</ol>}</CardContent></Card>}
    {renew&&!!property?.agreementHistory?.length&&<details className={styles.history}><summary>Agreement history <span>({property.agreementHistory.length})</span></summary><ol>{property.agreementHistory.map((event,index)=><li key={index}><strong>{historyLabel(event.action)}</strong><time>{formatDisplayDateTime(event.at)}</time>{event.previousTerms&&<details><summary>Previous agreed terms</summary><dl className={styles.detailGrid}>{Object.entries(event.previousTerms).map(([key,value])=><div key={key}><dt>{renewalLabels[key]||renewalFields.find(([field])=>field===key)?.[1]||key.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase())}</dt><dd>{displayTerm(key,value)}</dd></div>)}</dl></details>}</li>)}</ol></details>}
  </main>;
}
