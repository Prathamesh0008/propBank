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
import { useParams,Link } from '@/lib/navigation';
import { renewalFields,renewalPrefill,workflowRequest,type WorkflowProperty } from '@/lib/client-workflows';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Card,CardHeader,CardTitle,CardContent } from '@/ui/card';
import RentScheduleEditor from '@/components/RentScheduleEditor';
import {buildRenewalSchedule} from '@/lib/rent-resolution';
import {calculateAgreementEndDate,type RentScheduleRow} from '@/lib/rent-schedule';
import AmountInWords from '@/components/AmountInWords';

export default function AgreementWorkflow({renew}:{renew:boolean}) {
  const {propertyId}=useParams();const {user,loading:authLoading}=useAuth();const cache=useQueryClient();
  const submitting=useRef(false),validationRoot=useRef<HTMLElement>(null);
  const [renewalRows,setRenewalRows]=useState<RentScheduleRow[]>([]);
  const [renewInventoryVersion,setRenewInventoryVersion]=useState(0);
  const [renewInventory,setRenewInventory]=useState(false),[inventoryTenant,setInventoryTenant]=useState(''),[inventory,setInventory]=useState<InventoryItem[]>([]);
  const [terms,setTerms]=useState<Record<string,string>>({});const [notice,setNotice]=useState('1 Month');
  const [start,setStart]=useState(new Date().toISOString().slice(0,10));const [end,setEnd]=useState('');
  const [busy,setBusy]=useState(false),[feedback,setFeedback]=useState(''),[failure,setFailure]=useState('');
  const query=useQuery({queryKey:['agreement',propertyId,user?.uid],enabled:!!user&&!!propertyId,queryFn:()=>workflowRequest<{property:WorkflowProperty}>(`properties/${propertyId}`)});
  const property=query.data?.property,owner=property?.ownerUID===user?.uid||property?.userRole==='admin';
  const member=owner||property?.userRole==='tenant';
  const pending=property?.agreementRequest?.status==='pending'?property.agreementRequest:undefined;
  const reviewingPendingRenewal=renew&&owner&&pending?.kind==='renewal';
  const tenantProposedRenewal=reviewingPendingRenewal&&pending?.requestedBy!==user?.uid;
  useEffect(()=>{if(property){const next={...renewalPrefill(property),...(pending?.proposedTerms||pending?.terms||{})};setTerms(next);setRenewalRows(pending?.rentSchedule||buildRenewalSchedule(next));setNotice(String(pending?.noticePeriod||property.noticePeriod||'1 Month'));if(pending?.noticeStartDate||property.noticeStartDate)setStart(String(pending?.noticeStartDate||property.noticeStartDate).slice(0,10));setEnd(String(pending?.terminationDate||property.anticipatedTerminationDate||'').slice(0,10));}},[property,pending]);
  async function submit(action:string) {
    if(!property||busy||submitting.current)return;
    if(!hasEligibleAgreement(property)){setFailure('An eligible rental agreement is required.');return;}
    if(renewInventory&&action==='request'&&inventoryError(inventory)){setFailure(inventoryError(inventory));return;}
    if(!renew&&action==='terminate'&&!window.confirm('Finalize termination? Current tenancy ends; agreement history is retained.'))return;
    submitting.current=true;setBusy(true);setFailure('');setFeedback('');
    try {
      const endpoint=`agreements/${renew?(owner?'renew':'request-renewal'):(owner?'terminate':'request-termination')}`;
      const body={...(renew?{expectedRentTermsVersion:Number(property.rentTermsVersion||0)}:{}),...(renew&&owner&&renewInventory&&action==='request'?{inventory,inventoryTenantId:inventoryTenant,expectedInventoryVersion:renewInventoryVersion}:{}),propertyId:property.id,action,...(pending?{requestId:pending.id}:{}),...(renew&&action==='request'?{terms:{...Object.fromEntries(Object.entries(terms).filter(([,value])=>value!=='')),rentSchedule:renewalRows}}:!renew&&action!=='terminate'?{noticePeriod:notice,...(notice?{noticeStartDate:start,terminationDate:end}:{})}:{})};
      await workflowRequest(endpoint,body);
      await Promise.all([query.refetch(),cache.invalidateQueries({queryKey:['agreementInventory']}),cache.invalidateQueries({queryKey:['userProperties']}),cache.invalidateQueries({queryKey:['property',property.id]})]);
      setFeedback(action==='reject'?'Request rejected.':renew&&action==='approve'?'Renewal approved. Agreed terms updated.':!renew&&action==='terminate'?'Agreement terminated; history retained.':owner&&!renew?'Notice recorded. Final termination requires an owner decision.':'Request submitted; pending owner approval.');
    }catch(error){if(error instanceof FormRequestError&&error.kind==='validation'&&validationRoot.current)showFieldErrors(validationRoot.current,Object.fromEntries(Object.entries(error.fields).map(([key,value])=>[key.replace(/^terms\./,''),value])));setFailure(error instanceof Error?error.message:'Could not save agreement');}finally{submitting.current=false;setBusy(false);}
  }
  return <main ref={validationRoot} className={`container mx-auto max-w-5xl px-4 py-8 space-y-5 ${styles.workspace}`}>
    <Link className={styles.back} to="/manage-property">← Manage Property</Link>
    <Card className={styles.panel}><CardHeader><CardTitle>{renew?'Agreement renewal':'Agreement termination'}</CardTitle></CardHeader><CardContent className="space-y-5">
      {(authLoading||query.isLoading)&&<p role="status">Loading agreement…</p>}
      {(query.error||failure)&&<p role="alert" className="text-destructive">{query.error?.message||failure}</p>}
      {!authLoading&&!user&&<Link to="/auth">Sign in to manage agreements</Link>}
      {property&&<><h2 className="font-semibold break-words">{property.title} · {property.id}</h2>
        <p>Agreement status: {String(property.agreementStatus||'Active')} · {owner?'Owner':'Tenant'}</p>
        <p className="text-sm">Current rent: ₹{String(property.effectiveMonthlyRent||property.monthlyRent||'Not supplied')} · {formatDisplayDate(property.agreementStartDate)} → {formatDisplayDate(property.agreementEndDate)}</p>
        {pending&&<p className={styles.notice}>{reviewingPendingRenewal?(tenantProposedRenewal?'Tenant-proposed renewal terms are shown below for review. ':'Pending renewal terms are shown below for review. ')+'Approving accepts these exact terms.':'Pending '+pending.kind+' request. Existing terms remain in effect until the owner decides.'}</p>}
        {member&&property.agreementStatus!=='terminated'&&<form onSubmit={e=>{e.preventDefault();void submit('request');}} className="space-y-4">
          {renew?<div className="grid gap-4 sm:grid-cols-2">{renewalFields.map(([key,label])=><div key={key}><Label htmlFor={key}>{label}</Label><Input id={key} type={key.includes('Date')?'date':'text'} value={terms[key]||''} readOnly={reviewingPendingRenewal} aria-readonly={reviewingPendingRenewal} onChange={e=>setTerms(current=>{const next={...current,[key]:e.target.value};if(key==='agreementPeriod'||key==='agreementStartDate')next.agreementEndDate=calculateAgreementEndDate(next.agreementStartDate||'',next.agreementPeriod||'');return next;})}/>{['monthlyRent','securityDeposit','escalationAmount'].includes(key)&&<AmountInWords amount={terms[key]}/>}</div>)}<div><Label htmlFor="maintenance-payer">Maintenance paid by</Label><select id="maintenance-payer" className="h-10 w-full rounded border px-3" value={terms.maintenanceToBePaidBy||''} disabled={reviewingPendingRenewal} onChange={e=>setTerms({...terms,maintenanceToBePaidBy:e.target.value})}><option value="">Select</option><option value="owner">Owner</option><option value="tenant">Tenant</option></select></div></div>:<div className="grid gap-4 sm:grid-cols-3"><div><Label htmlFor="notice-period">Notice period</Label><Input id="notice-period" value={notice} onChange={e=>setNotice(e.target.value)}/></div><div><Label htmlFor="notice-start">Notice start</Label><Input id="notice-start" type="date" value={start} onChange={e=>setStart(e.target.value)} required/></div><div><Label htmlFor="termination-date">Termination date</Label><Input id="termination-date" type="date" min={start} value={end} onChange={e=>setEnd(e.target.value)} required/></div></div>}
          {renew&&<fieldset disabled={!!pending}><legend>Proposed renewal rent schedule</legend><RentScheduleEditor value={renewalRows} onChange={pending?()=>{}:rows=>{setRenewalRows(rows);if(rows[0])setTerms(current=>current.monthlyRent===rows[0].amount?current:{...current,monthlyRent:rows[0].amount});}} start={terms.agreementStartDate||''} end={terms.agreementEndDate||''} rent={terms.monthlyRent||''} percentage={terms.escalationPercentage} fixed={terms.escalationAmount}/><p>These proposed periods do not change current rent until an authorized renewal approval. Tenant acknowledgement follows the existing agreement workflow.</p></fieldset>}
          {renew&&owner&&!pending&&<section className="space-y-3"><label><input type="checkbox" checked={renewInventory} onChange={e=>{setRenewInventory(e.target.checked);const t=property.tenants?.find(t=>t.isActive&&t.id);setInventoryTenant(t?.id||'');setRenewInventoryVersion(t?.agreementInventory?.version||0);setInventory((t?.agreementInventory?.items??propertyInventory(property.furnishedChecklist)).map(item=>({...item})));}}/> Prepare a new inventory snapshot for this renewal</label>{renewInventory&&<><select aria-label="Renewal inventory tenancy" value={inventoryTenant} onChange={e=>{setInventoryTenant(e.target.value);const t=property.tenants?.find(t=>t.id===e.target.value);setRenewInventoryVersion(t?.agreementInventory?.version||0);setInventory((t?.agreementInventory?.items??propertyInventory(property.furnishedChecklist)).map(item=>({...item})));}}>{property.tenants?.filter(t=>t.isActive&&t.id).map(t=><option key={t.id} value={t.id}>{t.firstName||'Tenant'}</option>)}</select><InventoryEditor items={inventory} onChange={setInventory}/><p>Previous inventory remains unchanged. The new version requires tenant confirmation after renewal approval.</p></>}</section>}
          {renew&&pending?.inventoryProposal&&<InventorySnapshot snapshot={pending.inventoryProposal.snapshot}/>}
          <div className="flex flex-wrap gap-3">
            {!pending&&<Button disabled={busy||!hasEligibleAgreement(property)} type="submit">{renew?'Submit renewal request':owner?'Serve notice':'Request termination'}</Button>}
            {owner&&pending&&pending.kind===(renew?'renewal':'termination')&&<>{renew?<Button type="button" disabled={busy||!hasEligibleAgreement(property)} onClick={()=>void submit('approve')}>Approve renewal</Button>:<Button type="button" disabled={busy||!hasEligibleAgreement(property)||!start||!end} onClick={()=>void submit('request')}>Approve notice</Button>}<Button type="button" variant="outline" disabled={busy||!hasEligibleAgreement(property)} onClick={()=>void submit('reject')}>Reject request</Button></>}
            {owner&&!renew&&<Button type="button" variant="destructive" disabled={busy||!hasEligibleAgreement(property)} onClick={()=>void submit('terminate')}>Finalize termination</Button>}
          </div>
        </form>}
        {!member&&<p role="alert">Only the property owner or current tenant can use this workflow.</p>}
        {feedback&&<p role="status">{feedback}</p>}
        {property.tenants?.filter(t=>t.id&&(owner||t.userUID===user?.uid)).map(t=><AgreementInventoryPanel key={t.id} tenantId={t.id!} owner={owner} label={t.firstName||'Tenant'} initialItems={propertyInventory(property.furnishedChecklist)}/>)}
        <Link to={`/attach-documents/${property.id}`}>Agreement documents and receipts</Link>
      </>}
    </CardContent></Card>
    {property&&<Card className={styles.panel}><CardHeader><CardTitle>Agreement history</CardTitle></CardHeader><CardContent>{!property.agreementHistory?.length?<p>No agreement changes recorded.</p>:<ol className="space-y-3">{property.agreementHistory.map((event,index)=><li key={index} className="rounded border p-3 break-words"><p>{event.action.replaceAll('_',' ')} · {formatDisplayDateTime(event.at)}</p>{event.previousTerms&&<details><summary>Previous agreed terms</summary><dl>{Object.entries(event.previousTerms).map(([key,value])=><div key={key}>{key}: {/Date$/.test(key)?formatDisplayDate(value):String(value)}</div>)}</dl></details>}</li>)}</ol>}</CardContent></Card>}
  </main>;
}
